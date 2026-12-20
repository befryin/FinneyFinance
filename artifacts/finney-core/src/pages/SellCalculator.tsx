import { usePortfolios, useAccounts, useHoldings, useSecurities, usePrices, useTransactions, useContributions, useCategories, useLedgerTransactions, useLedgerSplits, useRules, useDistributionImports, useTransactionTypes } from '../hooks/useFinanceData';
import { useState, useMemo, useEffect } from 'react';
import { db } from '@/lib/db';
import { formatCurrency, formatPercent } from '@/lib/csvUtils';
import {
  computeLots,
  formatHoldingPeriod,
  calculateCcpcInvestmentTax,
  CCPC_PROVINCE_RATES,
  RDTOH_ADDITION_RATE,
  DIVIDEND_REFUND_RATE,
  DIVIDEND_TO_REFUND_FACTOR,
} from '@workspace/finance-logic';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Slider } from '@/components/ui/slider';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import {
  Calculator,
  TrendingDown,
  DollarSign,
  Percent,
  AlertTriangle,
  Info,
  Building2,
  User,
  RotateCcw,
  Layers,
  ArrowRightLeft,
  ChevronDown,
  ChevronUp,
  ShieldCheck,
  PiggyBank,
} from 'lucide-react';

// Canadian combined federal + provincial top marginal personal rates (approx 2024)
const PROVINCE_RATES: Record<string, { label: string; rate: number }> = {
  custom:  { label: 'Custom rate',            rate: 40.0 },
  AB:      { label: 'Alberta',                rate: 48.0 },
  BC:      { label: 'British Columbia',       rate: 53.5 },
  MB:      { label: 'Manitoba',               rate: 50.4 },
  NB:      { label: 'New Brunswick',          rate: 52.5 },
  NL:      { label: 'Newfoundland & Labrador',rate: 54.8 },
  NS:      { label: 'Nova Scotia',            rate: 54.0 },
  NT:      { label: 'NWT',                    rate: 47.1 },
  NU:      { label: 'Nunavut',                rate: 44.5 },
  ON:      { label: 'Ontario',                rate: 53.5 },
  PE:      { label: 'PEI',                    rate: 51.4 },
  QC:      { label: 'Quebec',                 rate: 53.3 },
  SK:      { label: 'Saskatchewan',           rate: 47.5 },
  YT:      { label: 'Yukon',                  rate: 48.0 },
};

const INCLUSION_OPTIONS = [
  { label: '50% — standard Canadian inclusion rate', value: 0.5 },
];

export default function SellCalculator() {
  const [selectedHoldingId, setSelectedHoldingId] = useState('');
  const [quantity, setQuantity]       = useState('');
  const [salePrice, setSalePrice]     = useState('');
  const [customAcb, setCustomAcb]     = useState('');
  const [commission, setCommission]   = useState('0');
  
  // Tax entity type: Personal vs Canadian Holding Corp (CCPC)
  const [entityType, setEntityType]   = useState<'personal' | 'ccpc'>('personal');

  // Personal tax settings
  const [province, setProvince]       = useState('ON');
  const [customRate, setCustomRate]   = useState(53.5);
  const [inclusionRate, setInclusionRate] = useState(0.5);

  // CCPC Holding Corporation tax settings
  const [ccpcProvince, setCcpcProvince] = useState('ON');
  const [customCorpAiiRate, setCustomCorpAiiRate] = useState<number>(50.17);
  const [customNonEligibleDivRate, setCustomNonEligibleDivRate] = useState<number>(47.74);
  const [customEligibleDivRate, setCustomEligibleDivRate] = useState<number>(39.34);
  const [existingNRdtoh, setExistingNRdtoh] = useState<string>('0');
  const [existingERdtoh, setExistingERdtoh] = useState<string>('0');
  const [existingGrip, setExistingGrip] = useState<string>('0');
  const [showAdvancedCcpcPools, setShowAdvancedCcpcPools] = useState<boolean>(false);
  const [activeCcpcTab, setActiveCcpcTab] = useState('waterfall');

  const holdings     = useHoldings().data || [];
  const securities   = useSecurities().data || [];
  const accounts     = useAccounts().data || [];
  const prices       = usePrices().data || [];
  const transactions = useTransactions('all').data || [];

  const allTxTypes = useTransactionTypes().data || [];
  const typeMap    = new Map(allTxTypes.map((t: any) => [t.name.toLowerCase(), t]));

  const secMap   = useMemo(() => new Map((securities || []).map(s => [s.id, s])), [securities]);
  const acctMap  = useMemo(() => new Map((accounts   || []).map(a => [a.id, a])), [accounts]);
  const priceMap = useMemo(() => new Map((prices     || []).map(p => [p.symbol, p])), [prices]);

  // Build the option list: one entry per holding that has shares
  // Retrieve averageCost directly from holding, calculate bookValue = shares * averageCost
  const holdingOptions = useMemo(() => {
    return (holdings || [])
      .filter(h => Number(h.shares) > 0)
      .map(h => {
        const sec   = secMap.get(h.securityId);
        const acct  = acctMap.get(h.accountId);
        const shares = Number(h.shares) || 0;
        const avg    = Number(h.averageCost) || 0;
        const bookVal = (h.bookValue !== null && h.bookValue !== undefined && !isNaN(Number(h.bookValue)))
          ? Number(h.bookValue)
          : (shares * avg);
        const avgCost = avg > 0 ? avg : (shares > 0 ? bookVal / shares : 0);
        const px     = sec ? priceMap.get(sec.symbol) : null;
        const currentPrice = px?.price ?? avgCost;
        const currency = ((sec?.currency || acct?.currency || 'CAD') as 'CAD' | 'USD');

        return {
          id: h.id,
          sec,
          acct,
          h,
          shares,
          avg: avgCost,
          bookValue: bookVal,
          currentPrice,
          currency,
        };
      })
      .filter(o => o.sec)
      .sort((a, b) => (a.sec!.symbol).localeCompare(b.sec!.symbol));
  }, [holdings, secMap, acctMap, priceMap]);

  const selected = holdingOptions.find(o => o.id === selectedHoldingId);

  // When a holding is selected, pre-fill price, quantity, and ACB
  const handleSelectHolding = (id: string) => {
    setSelectedHoldingId(id);
    const opt = holdingOptions.find(o => o.id === id);
    if (opt) {
      setSalePrice(opt.currentPrice.toFixed(2));
      setCustomAcb(opt.avg > 0 ? opt.avg.toFixed(4) : '');
      setQuantity('');
    }
  };

  // Support URL query parameters (?holding=... or ?security=... or ?account=...)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const holdingId = params.get('holding');
    const secId = params.get('security');
    const accId = params.get('account');

    if (holdingId && holdingOptions.some(o => o.id === holdingId)) {
      handleSelectHolding(holdingId);
    } else if (secId) {
      const match = holdingOptions.find(o => o.sec?.id === secId && (!accId || o.acct?.id === accId));
      if (match) {
        handleSelectHolding(match.id);
      }
    }
  }, [holdingOptions]);

  // Handle CCPC province change
  const handleCcpcProvinceChange = (prov: string) => {
    setCcpcProvince(prov);
    if (prov !== 'custom' && CCPC_PROVINCE_RATES[prov]) {
      setCustomCorpAiiRate(CCPC_PROVINCE_RATES[prov].corporateAiiRate);
      setCustomNonEligibleDivRate(CCPC_PROVINCE_RATES[prov].personalNonEligibleDivRate);
      setCustomEligibleDivRate(CCPC_PROVINCE_RATES[prov].personalEligibleDivRate);
    }
  };

  // ── Core calculations ──────────────────────────────────────────────────────
  const calc = useMemo(() => {
    if (!selected) return null;
    const qty   = parseFloat(quantity)   || 0;
    const price = parseFloat(salePrice)  || 0;
    const comm  = parseFloat(commission) || 0;

    if (qty <= 0 || price <= 0) return null;

    const { h, shares: totalShares, currency } = selected;
    const userAcb = parseFloat(customAcb);
    const avgCost = (!isNaN(userAcb) && userAcb >= 0) ? userAcb : selected.avg;
    const acbRemoved  = avgCost * qty;
    const proceeds    = qty * price - comm;
    const capitalGain = proceeds - acbRemoved;
    const taxableGain = capitalGain * inclusionRate;

    const marginalRate = province === 'custom' ? customRate / 100 : PROVINCE_RATES[province]!.rate / 100;
    const taxOwing     = Math.max(0, taxableGain * marginalRate);
    const afterTax     = proceeds - taxOwing;
    const effectiveRate = capitalGain > 0 ? (taxOwing / capitalGain) * 100 : 0;

    // Break-even: price where gain = 0 → price = (acbRemoved + comm) / qty
    const breakEvenPrice = qty > 0 ? (acbRemoved + comm) / qty : 0;

    // Remaining position after sell
    const remainingShares = Math.max(0, totalShares - qty);
    const remainingBook   = remainingShares * avgCost;

    return {
      qty, price, comm, avgCost, acbRemoved, proceeds,
      capitalGain, taxableGain, taxOwing, afterTax, effectiveRate,
      breakEvenPrice, remainingShares, remainingBook, marginalRate,
      currency,
    };
  }, [selected, quantity, salePrice, commission, customAcb, province, customRate, inclusionRate]);

  // ── CCPC Holding Corporation calculations ──────────────────────────────────
  const ccpcCalc = useMemo(() => {
    if (!selected || !calc) return null;
    if (entityType !== 'ccpc') return null;

    const corpAiiRate = ccpcProvince === 'custom'
      ? customCorpAiiRate
      : CCPC_PROVINCE_RATES[ccpcProvince]?.corporateAiiRate ?? 50.17;

    const nonEligRate = ccpcProvince === 'custom'
      ? customNonEligibleDivRate
      : CCPC_PROVINCE_RATES[ccpcProvince]?.personalNonEligibleDivRate ?? 47.74;

    const eligRate = ccpcProvince === 'custom'
      ? customEligibleDivRate
      : CCPC_PROVINCE_RATES[ccpcProvince]?.personalEligibleDivRate ?? 39.34;

    // Use the CCPC's selected province for direct-personal comparison (avoid stale hidden personal province)
    const persCapGainsRate = ccpcProvince === 'custom'
      ? customRate
      : PROVINCE_RATES[ccpcProvince]?.rate ?? PROVINCE_RATES[province]?.rate ?? 53.53;

    return calculateCcpcInvestmentTax({
      capitalGain: calc.capitalGain,
      proceeds: calc.proceeds,
      acbRemoved: calc.acbRemoved,
      corporateAiiRate: corpAiiRate,
      personalNonEligibleDivRate: nonEligRate,
      personalEligibleDivRate: eligRate,
      personalCapitalGainsRate: persCapGainsRate,
      existingNRdtoh: parseFloat(existingNRdtoh) || 0,
      existingERdtoh: parseFloat(existingERdtoh) || 0,
      existingGrip: parseFloat(existingGrip) || 0,
    });
  }, [
    selected,
    calc,
    entityType,
    ccpcProvince,
    customCorpAiiRate,
    customNonEligibleDivRate,
    customEligibleDivRate,
    province,
    customRate,
    existingNRdtoh,
    existingERdtoh,
    existingGrip,
  ]);

  // ── FIFO lot matching scoped strictly to the selected holding's account ───
  const fifoLots = useMemo(() => {
    if (!selected || !transactions) return null;
    const scopedTxs = transactions.filter((t) => t.accountId === selected.h.accountId);
    const { openLots } = computeLots(scopedTxs as any, selected.h.securityId, selected.sec!.symbol, typeMap as any);
    return openLots;
  }, [selected, transactions, typeMap]);

  // Show which FIFO lots would be sold for the entered quantity
  const fifoMatch = useMemo(() => {
    if (!fifoLots || !calc || calc.qty <= 0) return [];
    let remaining = calc.qty;
    const matches: Array<{ lot: typeof fifoLots[0]; sharesSold: number; cost: number; gain: number }> = [];
    for (const lot of [...fifoLots].sort((a, b) => a.purchaseDate.localeCompare(b.purchaseDate))) {
      if (remaining <= 0) break;
      const fromLot = Math.min(lot.sharesRemaining, remaining);
      const cost = fromLot * lot.costPerShare;
      const gain = fromLot * (calc.price) - cost;
      matches.push({ lot, sharesSold: fromLot, cost, gain });
      remaining -= fromLot;
    }
    return matches;
  }, [fifoLots, calc]);

  const maxShares = selected?.shares ?? 0;
  const isOverSell = (parseFloat(quantity) || 0) > maxShares;
  const isAcbModified = selected && customAcb !== '' && Math.abs(parseFloat(customAcb) - selected.avg) > 0.0001;

  return (
    <div className="p-6 space-y-6">
      {/* ── Page Header ── */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Calculator className="h-6 w-6 text-emerald-500" />
            Sell Calculator
          </h1>
          <p className="text-muted-foreground text-sm mt-1">
            Estimate capital gains tax, ACB recovery, and Canadian holding corporation (CCPC) RDTOH / GRIP flow-through
          </p>
        </div>

        {/* Entity toggle */}
        <div className="flex items-center gap-2 bg-muted/60 p-1 rounded-lg border border-border self-start sm:self-auto">
          <Button
            type="button"
            variant={entityType === 'personal' ? 'default' : 'ghost'}
            size="sm"
            onClick={() => setEntityType('personal')}
            className={cn('text-xs flex items-center gap-1.5 h-8', entityType === 'personal' && 'shadow-sm')}
          >
            <User className="h-3.5 w-3.5" />
            Individual / Personal
          </Button>
          <Button
            type="button"
            variant={entityType === 'ccpc' ? 'default' : 'ghost'}
            size="sm"
            onClick={() => setEntityType('ccpc')}
            className={cn('text-xs flex items-center gap-1.5 h-8', entityType === 'ccpc' && 'bg-blue-600 hover:bg-blue-700 text-white shadow-sm')}
          >
            <Building2 className="h-3.5 w-3.5" />
            Holding Corp (CCPC)
          </Button>
        </div>
      </div>

      {/* ── Inputs ── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Left: trade inputs */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center justify-between">
              <span>Trade Details</span>
              {selected && (
                <Badge variant="outline" className="text-xs">
                  {selected.currency} Account
                </Badge>
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* Holding */}
            <div className="space-y-1.5">
              <Label className="text-xs">Security / Account</Label>
              <Select value={selectedHoldingId} onValueChange={handleSelectHolding}>
                <SelectTrigger>
                  <SelectValue placeholder="Choose a holding…" />
                </SelectTrigger>
                <SelectContent>
                  {holdingOptions.map(o => (
                    <SelectItem key={o.id} value={o.id}>
                      <span className="font-semibold">{o.sec!.symbol}</span>
                      <span className="text-muted-foreground ml-2 text-xs">
                        {o.acct?.name} · {o.shares.toFixed(2)} sh · ACB {formatCurrency(o.avg, o.currency)}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {selected && (
              <>
                {/* Position summary */}
                <div className="rounded-md bg-muted/40 p-3 text-xs space-y-1.5 border border-border/50">
                  <div className="flex justify-between items-center">
                    <span className="text-muted-foreground">Shares held</span>
                    <span className="num font-semibold">{selected.shares.toFixed(4)}</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-muted-foreground">Tracked ACB (avg cost)</span>
                    <span className="num font-medium">{formatCurrency(selected.avg, selected.currency)} / share</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-muted-foreground">Total Book Value</span>
                    <span className="num font-medium">{formatCurrency(selected.bookValue, selected.currency)}</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-muted-foreground">Current market price</span>
                    <span className="num font-semibold text-emerald-600 dark:text-emerald-400">
                      {formatCurrency(selected.currentPrice, selected.currency)}
                    </span>
                  </div>
                </div>

                {/* Adjusted Cost Base (ACB) Override */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs flex items-center gap-1.5">
                      <span>ACB per share</span>
                      {isAcbModified && (
                        <Badge variant="secondary" className="text-[10px] px-1 py-0 bg-amber-100 text-amber-800 border-amber-200">
                          Custom
                        </Badge>
                      )}
                    </Label>
                    {isAcbModified && (
                      <button
                        type="button"
                        onClick={() => setCustomAcb(selected.avg.toFixed(4))}
                        className="text-[11px] text-blue-600 hover:underline flex items-center gap-1"
                      >
                        <RotateCcw className="h-3 w-3" /> Revert to tracked ({formatCurrency(selected.avg, selected.currency)})
                      </button>
                    )}
                  </div>
                  <Input
                    type="number"
                    min="0"
                    step="0.0001"
                    value={customAcb}
                    onChange={e => setCustomAcb(e.target.value)}
                    placeholder={selected.avg.toFixed(4)}
                    className="num"
                  />
                  <p className="text-[10px] text-muted-foreground">
                    Retrieved from your transaction history and Capital Gains report. You can adjust it here for what-if scenarios.
                  </p>
                </div>

                {/* Quantity */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs">Shares to sell</Label>
                    <button
                      onClick={() => setQuantity(selected.shares.toFixed(4))}
                      className="text-xs text-emerald-600 hover:underline font-medium"
                    >
                      Sell all ({selected.shares.toFixed(4)})
                    </button>
                  </div>
                  <Input
                    type="number"
                    min="0"
                    max={maxShares}
                    step="0.0001"
                    value={quantity}
                    onChange={e => setQuantity(e.target.value)}
                    placeholder={`max ${maxShares.toFixed(4)}`}
                    className={cn('num', isOverSell && 'border-rose-400 focus-visible:ring-rose-400')}
                  />
                  {isOverSell && (
                    <p className="text-xs text-rose-600 flex items-center gap-1">
                      <AlertTriangle className="h-3 w-3" /> Exceeds shares held ({maxShares.toFixed(4)})
                    </p>
                  )}
                  {/* Quantity slider */}
                  {maxShares > 0 && (
                    <Slider
                      min={0}
                      max={maxShares}
                      step={maxShares / 100}
                      value={[parseFloat(quantity) || 0]}
                      onValueChange={([v]) => setQuantity((v ?? 0).toFixed(4))}
                      className="mt-2"
                    />
                  )}
                </div>

                {/* Sale price */}
                <div className="space-y-1.5">
                  <Label className="text-xs">Sale price per share</Label>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={salePrice}
                    onChange={e => setSalePrice(e.target.value)}
                    className="num"
                  />
                </div>

                {/* Commission */}
                <div className="space-y-1.5">
                  <Label className="text-xs">Commission / transaction fees</Label>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={commission}
                    onChange={e => setCommission(e.target.value)}
                    className="num"
                  />
                </div>
              </>
            )}
          </CardContent>
        </Card>

        {/* Right: Tax parameters */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center justify-between">
              <span>{entityType === 'personal' ? 'Personal Tax Parameters' : 'CCPC HoldCo Tax Parameters'}</span>
              <Badge variant={entityType === 'personal' ? 'outline' : 'secondary'} className={entityType === 'ccpc' ? 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300' : ''}>
                {entityType === 'personal' ? 'Individual' : 'Canadian HoldCo (CCPC)'}
              </Badge>
            </CardTitle>
            <CardDescription className="text-xs">
              {entityType === 'personal'
                ? 'Combined federal & provincial marginal personal tax rates'
                : 'Corporate Part I tax on Aggregate Investment Income (AII), RDTOH, and personal dividend flow-through'}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {entityType === 'personal' ? (
              <>
                {/* Province */}
                <div className="space-y-1.5">
                  <Label className="text-xs">Province / Territory</Label>
                  <Select
                    value={province}
                    onValueChange={p => {
                      setProvince(p);
                      if (p !== 'custom' && PROVINCE_RATES[p]) {
                        setCustomRate(PROVINCE_RATES[p].rate);
                      }
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {Object.entries(PROVINCE_RATES).map(([k, v]) => (
                        <SelectItem key={k} value={k}>
                          {v.label}{k !== 'custom' ? ` — ${v.rate}% top marginal` : ''}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-[11px] text-muted-foreground">Top combined federal + provincial marginal rate</p>
                </div>

                {/* Marginal rate slider */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs">
                      {province === 'custom' ? 'Your personal marginal rate' : 'Marginal rate'}
                    </Label>
                    <span className="text-sm font-bold num tabular-nums">
                      {province === 'custom' ? customRate.toFixed(1) : PROVINCE_RATES[province]?.rate.toFixed(1)}%
                    </span>
                  </div>
                  <Slider
                    min={15}
                    max={58}
                    step={0.5}
                    value={[province === 'custom' ? customRate : PROVINCE_RATES[province]?.rate ?? 40]}
                    onValueChange={([v]) => {
                      setProvince('custom');
                      setCustomRate(v ?? 40);
                    }}
                  />
                  <div className="flex justify-between text-[10px] text-muted-foreground">
                    <span>15%</span>
                    <span>← drag to set custom rate</span>
                    <span>58%</span>
                  </div>
                </div>

                {/* Inclusion rate */}
                <div className="space-y-1.5">
                  <Label className="text-xs">Capital gains inclusion rate</Label>
                  <div className="space-y-2">
                    {INCLUSION_OPTIONS.map(opt => (
                      <label key={opt.value} className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="radio"
                          name="inclusion"
                          checked={Math.abs(inclusionRate - opt.value) < 0.001}
                          onChange={() => setInclusionRate(opt.value)}
                          className="accent-emerald-500"
                        />
                        <span className="text-xs">{opt.label}</span>
                      </label>
                    ))}
                  </div>
                </div>

                {/* Info note */}
                <div className="rounded-md bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 p-3 flex gap-2">
                  <Info className="h-4 w-4 text-blue-500 flex-shrink-0 mt-0.5" />
                  <p className="text-[11px] text-blue-700 dark:text-blue-300">
                    Rates shown are approximate top marginal rates for 2024. Your actual rate depends on your total taxable income. Consult a tax advisor for filing your T1 General.
                  </p>
                </div>
              </>
            ) : (
              /* Canadian Holding Corp (CCPC) inputs */
              <div className="space-y-4">
                {/* Corporate Province */}
                <div className="space-y-1.5">
                  <Label className="text-xs">Corporate Jurisdiction (Province)</Label>
                  <Select value={ccpcProvince} onValueChange={handleCcpcProvinceChange}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {Object.entries(CCPC_PROVINCE_RATES).map(([k, v]) => (
                        <SelectItem key={k} value={k}>
                          {v.label}{k !== 'custom' ? ` — ${v.corporateAiiRate}% Corp AII` : ''}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-[10px] text-muted-foreground">
                    Sets corporate investment tax rate on AII and shareholder personal dividend tax rates.
                  </p>
                </div>

                {/* Corporate Investment Tax Rate (AII) */}
                <div className="rounded-lg border p-3 bg-muted/20 space-y-2">
                  <div className="flex justify-between items-center">
                    <Label className="text-xs font-semibold">Corporate Tax on Investment Income (AII)</Label>
                    <span className="text-xs font-bold num">{customCorpAiiRate.toFixed(2)}%</span>
                  </div>
                  <div className="text-[11px] text-muted-foreground flex justify-between">
                    <span>Federal: 38.67% (incl. 10.67% ART)</span>
                    <span>Provincial: {(customCorpAiiRate - 38.6667).toFixed(2)}%</span>
                  </div>
                  <div className="text-[11px] text-blue-600 dark:text-blue-400 font-medium">
                    ↳ Of this, <strong>30.67%</strong> is refundable via Non-Eligible RDTOH (nRDTOH). Permanent corp tax is ~{(customCorpAiiRate - 30.6667).toFixed(2)}%.
                  </div>
                </div>

                {/* Shareholder Dividend Marginal Rates */}
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs">Personal Non-Eligible Div Rate</Label>
                    <Input
                      type="number"
                      step="0.1"
                      value={customNonEligibleDivRate}
                      onChange={e => {
                        setCcpcProvince('custom');
                        setCustomNonEligibleDivRate(parseFloat(e.target.value) || 0);
                      }}
                      className="num h-8 text-xs"
                    />
                    <p className="text-[10px] text-muted-foreground">Top marginal rate on regular dividends</p>
                  </div>

                  <div className="space-y-1">
                    <Label className="text-xs">Personal Eligible Div Rate</Label>
                    <Input
                      type="number"
                      step="0.1"
                      value={customEligibleDivRate}
                      onChange={e => {
                        setCcpcProvince('custom');
                        setCustomEligibleDivRate(parseFloat(e.target.value) || 0);
                      }}
                      className="num h-8 text-xs"
                    />
                    <p className="text-[10px] text-muted-foreground">Top marginal rate on eligible dividends</p>
                  </div>
                </div>

                {/* Pre-existing Pools Toggle (RDTOH, GRIP) */}
                <div className="border-t pt-3">
                  <button
                    type="button"
                    onClick={() => setShowAdvancedCcpcPools(!showAdvancedCcpcPools)}
                    className="text-xs font-medium text-blue-600 dark:text-blue-400 flex items-center gap-1 hover:underline"
                  >
                    {showAdvancedCcpcPools ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                    {showAdvancedCcpcPools ? 'Hide Pre-Existing Corporate Pools' : 'Add Pre-Existing RDTOH & GRIP Balances (Optional)'}
                  </button>

                  {showAdvancedCcpcPools && (
                    <div className="mt-3 space-y-3 bg-muted/40 p-3 rounded-md text-xs border border-border">
                      <p className="text-[11px] text-muted-foreground">
                        If your holding corp has existing opening balances on its T2 return:
                      </p>
                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <Label className="text-[11px]">Existing nRDTOH</Label>
                          <Input
                            type="number"
                            min="0"
                            step="100"
                            value={existingNRdtoh}
                            onChange={e => setExistingNRdtoh(e.target.value)}
                            className="num h-8 text-xs mt-1"
                            placeholder="0"
                          />
                        </div>
                        <div>
                          <Label className="text-[11px]">Existing eRDTOH</Label>
                          <Input
                            type="number"
                            min="0"
                            step="100"
                            value={existingERdtoh}
                            onChange={e => setExistingERdtoh(e.target.value)}
                            className="num h-8 text-xs mt-1"
                            placeholder="0"
                          />
                        </div>
                        <div>
                          <Label className="text-[11px]">Existing GRIP</Label>
                          <Input
                            type="number"
                            min="0"
                            step="100"
                            value={existingGrip}
                            onChange={e => setExistingGrip(e.target.value)}
                            className="num h-8 text-xs mt-1"
                            placeholder="0"
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* ── Results ── */}
      {calc && selected && !isOverSell && (
        <>
          {entityType === 'personal' ? (
            /* Personal summary cards */
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {[
                {
                  icon: DollarSign,
                  label: 'Net Proceeds',
                  value: formatCurrency(calc.proceeds, calc.currency),
                  sub: `${calc.qty.toFixed(4)} sh × ${formatCurrency(calc.price, calc.currency)} − ${formatCurrency(calc.comm, calc.currency)} fee`,
                  color: 'text-foreground',
                  bg: '',
                },
                {
                  icon: TrendingDown,
                  label: 'Capital Gain',
                  value: `${calc.capitalGain >= 0 ? '+' : ''}${formatCurrency(calc.capitalGain, calc.currency)}`,
                  sub: `${formatPercent(calc.acbRemoved > 0 ? (calc.capitalGain / calc.acbRemoved * 100) : 0)} gain on ACB`,
                  color: calc.capitalGain >= 0 ? 'text-emerald-600' : 'text-rose-600',
                  bg: calc.capitalGain >= 0 ? 'bg-emerald-50 border-emerald-200 dark:bg-emerald-950/20 dark:border-emerald-900' : 'bg-rose-50 border-rose-200 dark:bg-rose-950/20 dark:border-rose-900',
                },
                {
                  icon: Percent,
                  label: 'Personal Tax Owing',
                  value: formatCurrency(calc.taxOwing, calc.currency),
                  sub: `${(calc.marginalRate * 100).toFixed(1)}% × ${(inclusionRate * 100).toFixed(0)}% inclusion`,
                  color: 'text-rose-600',
                  bg: calc.taxOwing > 0 ? 'bg-rose-50 border-rose-200 dark:bg-rose-950/20 dark:border-rose-900' : '',
                },
                {
                  icon: DollarSign,
                  label: 'After-Tax Proceeds',
                  value: formatCurrency(calc.afterTax, calc.currency),
                  sub: `${calc.effectiveRate.toFixed(1)}% effective rate on gain`,
                  color: 'text-foreground font-bold',
                  bg: 'bg-emerald-50 border-emerald-200 dark:bg-emerald-950/30 dark:border-emerald-800',
                },
              ].map(c => (
                <div key={c.label} className={cn('rounded-lg border p-4', c.bg || 'border-border')}>
                  <div className="flex items-center gap-1.5 mb-1">
                    <c.icon className="h-3.5 w-3.5 text-muted-foreground" />
                    <p className="text-xs text-muted-foreground">{c.label}</p>
                  </div>
                  <p className={cn('text-lg font-bold num', c.color)}>{c.value}</p>
                  <p className="text-[10px] text-muted-foreground mt-0.5">{c.sub}</p>
                </div>
              ))}
            </div>
          ) : (
            /* CCPC summary cards */
            ccpcCalc && (
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-lg border p-4 border-border bg-card">
                  <div className="flex items-center gap-1.5 mb-1">
                    <Building2 className="h-3.5 w-3.5 text-blue-500" />
                    <p className="text-xs text-muted-foreground">Corporate Net Proceeds</p>
                  </div>
                  <p className="text-lg font-bold num">{formatCurrency(calc.proceeds, calc.currency)}</p>
                  <p className="text-[10px] text-muted-foreground mt-0.5">
                    Gain: {formatCurrency(ccpcCalc.capitalGain, calc.currency)} | ACB: {formatCurrency(calc.acbRemoved, calc.currency)}
                  </p>
                </div>

                <div className="rounded-lg border p-4 border-emerald-200 bg-emerald-50 dark:bg-emerald-950/20 dark:border-emerald-900">
                  <div className="flex items-center gap-1.5 mb-1">
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                    <p className="text-xs text-emerald-800 dark:text-emerald-300 font-medium">Tax-Free CDA Addition</p>
                  </div>
                  <p className="text-lg font-bold num text-emerald-600 dark:text-emerald-400">
                    +{formatCurrency(ccpcCalc.cdaAddition, calc.currency)}
                  </p>
                  <p className="text-[10px] text-muted-foreground mt-0.5">
                    50% non-taxable gain → Capital Dividend Account
                  </p>
                </div>

                <div className="rounded-lg border p-4 border-amber-200 bg-amber-50 dark:bg-amber-950/20 dark:border-amber-900">
                  <div className="flex items-center gap-1.5 mb-1">
                    <ArrowRightLeft className="h-3.5 w-3.5 text-amber-600" />
                    <p className="text-xs text-amber-800 dark:text-amber-300 font-medium">Upfront Corp Tax (AII)</p>
                  </div>
                  <p className="text-lg font-bold num text-amber-700 dark:text-amber-400">
                    {formatCurrency(ccpcCalc.corporateTaxPayable, calc.currency)}
                  </p>
                  <p className="text-[10px] text-muted-foreground mt-0.5">
                    {formatCurrency(ccpcCalc.refundableTaxAddition, calc.currency)} refundable via nRDTOH (30.67%)
                  </p>
                </div>

                <div className="rounded-lg border p-4 border-blue-200 bg-blue-50 dark:bg-blue-950/30 dark:border-blue-800">
                  <div className="flex items-center gap-1.5 mb-1">
                    <PiggyBank className="h-3.5 w-3.5 text-blue-600" />
                    <p className="text-xs text-blue-800 dark:text-blue-300 font-medium">Net Shareholder Flow-Through</p>
                  </div>
                  <p className="text-lg font-bold num text-blue-700 dark:text-blue-400 font-extrabold">
                    {formatCurrency(ccpcCalc.flowThrough.netProceedsAfterAllTaxes, calc.currency)}
                  </p>
                  <p className="text-[10px] text-muted-foreground mt-0.5">
                    After corp tax, dividend refund, & personal dividend taxes
                  </p>
                </div>
              </div>
            )
          )}

          {/* ── Detailed Breakdown ── */}
          {entityType === 'personal' ? (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* ACB waterfall */}
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">ACB Calculation (Canadian method)</CardTitle>
                </CardHeader>
                <CardContent>
                  <table className="w-full text-xs">
                    <tbody className="divide-y divide-border">
                      {[
                        { label: 'Shares sold', value: calc.qty.toFixed(4), unit: 'sh', highlight: false },
                        { label: 'Sale price', value: formatCurrency(calc.price, calc.currency), unit: '/sh', highlight: false },
                        { label: 'Gross proceeds', value: formatCurrency(calc.qty * calc.price, calc.currency), unit: '', highlight: false },
                        { label: '− Commission / fees', value: `−${formatCurrency(calc.comm, calc.currency)}`, unit: '', highlight: false },
                        { label: 'Net proceeds', value: formatCurrency(calc.proceeds, calc.currency), unit: '', highlight: true },
                        { label: 'ACB per share (cost base)', value: formatCurrency(calc.avgCost, calc.currency), unit: '/sh', highlight: false },
                        { label: '− ACB removed (capital recovery)', value: `−${formatCurrency(calc.acbRemoved, calc.currency)}`, unit: '', highlight: false },
                        { label: 'Capital gain / loss', value: `${calc.capitalGain >= 0 ? '+' : ''}${formatCurrency(calc.capitalGain, calc.currency)}`, unit: '', highlight: true, color: calc.capitalGain >= 0 ? 'text-emerald-600' : 'text-rose-600' },
                        { label: `× ${(inclusionRate * 100).toFixed(0)}% inclusion rate`, value: formatCurrency(calc.taxableGain, calc.currency), unit: '', highlight: false },
                        { label: `× ${(calc.marginalRate * 100).toFixed(1)}% marginal rate`, value: formatCurrency(calc.taxOwing, calc.currency), unit: '', highlight: false, color: 'text-rose-600' },
                      ].map((row, i) => (
                        <tr key={i} className={cn(row.highlight ? 'bg-muted/50 font-medium' : '')}>
                          <td className="py-1.5 text-muted-foreground">{row.label}</td>
                          <td className={cn('py-1.5 text-right num font-semibold', row.color)}>
                            {row.value}<span className="font-normal text-muted-foreground ml-0.5">{row.unit}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>

                  {/* Remaining position */}
                  {calc.remainingShares > 0 && (
                    <div className="mt-3 pt-3 border-t border-border">
                      <p className="text-xs text-muted-foreground mb-1.5">Remaining position after sell</p>
                      <div className="flex justify-between text-xs">
                        <span className="text-muted-foreground">Shares</span>
                        <span className="num">{calc.remainingShares.toFixed(4)}</span>
                      </div>
                      <div className="flex justify-between text-xs">
                        <span className="text-muted-foreground">Book value (ACB)</span>
                        <span className="num">{formatCurrency(calc.remainingBook, calc.currency)}</span>
                      </div>
                      <div className="flex justify-between text-xs">
                        <span className="text-muted-foreground">Average cost unchanged</span>
                        <span className="num">{formatCurrency(calc.avgCost, calc.currency)}/sh</span>
                      </div>
                    </div>
                  )}

                  {/* Break-even */}
                  <div className={cn(
                    'mt-3 pt-3 border-t border-border rounded-md p-3 -mx-1',
                    calc.capitalGain < 0 ? 'bg-amber-50 dark:bg-amber-950/20' : '',
                  )}>
                    <p className="text-xs text-muted-foreground">Break-even sale price (zero gain)</p>
                    <p className="text-base font-bold num mt-0.5">{formatCurrency(calc.breakEvenPrice, calc.currency)}</p>
                    <p className="text-[10px] text-muted-foreground">
                      {calc.price > calc.breakEvenPrice
                        ? `You are ${formatCurrency(calc.price - calc.breakEvenPrice, calc.currency)}/share above break-even`
                        : `You are ${formatCurrency(calc.breakEvenPrice - calc.price, calc.currency)}/share below break-even`}
                    </p>
                  </div>
                </CardContent>
              </Card>

              {/* FIFO lot preview */}
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm flex items-center justify-between">
                    <span>FIFO Lot Preview</span>
                    <Badge variant="outline" className="text-[10px] font-normal">informational</Badge>
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-[11px] text-muted-foreground mb-3">
                    Which lots would be sold first (oldest first). Gain shown is per-lot at entered price. <strong>Canada uses ACB above for tax.</strong>
                  </p>
                  {fifoMatch.length === 0 ? (
                    <p className="text-xs text-muted-foreground text-center py-6">Enter a quantity to see lot preview</p>
                  ) : (
                    <div className="space-y-2">
                      {fifoMatch.map(({ lot, sharesSold, cost, gain }, i) => (
                        <div key={i} className={cn(
                          'rounded-md border p-2.5 text-xs',
                          gain < 0 ? 'border-rose-200 bg-rose-50/50 dark:bg-rose-950/20' : 'border-emerald-200 bg-emerald-50/30 dark:bg-emerald-950/20',
                        )}>
                          <div className="flex items-center justify-between mb-1">
                            <span className="font-semibold">Lot {i + 1}</span>
                            <div className="flex items-center gap-1.5">
                              <Badge className={cn(
                                'text-[10px] px-1.5 py-0 border-0',
                                lot.holdingDays > 365 ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300' : 'bg-amber-100 text-amber-700 dark:bg-amber-900/60 dark:text-amber-300',
                              )}>
                                {formatHoldingPeriod(lot.holdingDays)}
                              </Badge>
                              <span className={cn('font-bold num', gain >= 0 ? 'text-emerald-600' : 'text-rose-600')}>
                                {gain >= 0 ? '+' : ''}{formatCurrency(gain, calc.currency)}
                              </span>
                            </div>
                          </div>
                          <div className="grid grid-cols-2 gap-x-4 text-muted-foreground">
                            <span>Purchased</span><span className="num text-foreground">{lot.purchaseDate}</span>
                            <span>Shares sold</span><span className="num text-foreground">{sharesSold.toFixed(4)}</span>
                            <span>Lot cost/sh</span><span className="num text-foreground">{formatCurrency(lot.costPerShare, calc.currency)}</span>
                            <span>Total lot cost</span><span className="num text-foreground">{formatCurrency(cost, calc.currency)}</span>
                          </div>
                        </div>
                      ))}

                      {fifoMatch.length > 0 && (
                        <div className="rounded-md bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 p-2.5 mt-2">
                          <p className="text-[11px] text-blue-700 dark:text-blue-300">
                            <strong>FIFO total gain: </strong>
                            <span className={cn('num font-bold', fifoMatch.reduce((s, m) => s + m.gain, 0) >= 0 ? 'text-emerald-700' : 'text-rose-700')}>
                              {fifoMatch.reduce((s, m) => s + m.gain, 0) >= 0 ? '+' : ''}
                              {formatCurrency(fifoMatch.reduce((s, m) => s + m.gain, 0), calc.currency)}
                            </span>
                            {' vs ACB gain: '}
                            <span className={cn('num font-bold', calc.capitalGain >= 0 ? 'text-emerald-700' : 'text-rose-700')}>
                              {calc.capitalGain >= 0 ? '+' : ''}{formatCurrency(calc.capitalGain, calc.currency)}
                            </span>
                            . Canada taxes using the ACB (average cost) figure.
                          </p>
                        </div>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          ) : (
            /* CCPC Holding Corporation detailed breakdown tabs */
            ccpcCalc && (
              <div className="space-y-4">
                <Tabs value={activeCcpcTab} onValueChange={setActiveCcpcTab} className="w-full">
                  <TabsList className="grid grid-cols-4 w-full">
                    <TabsTrigger value="waterfall" className="text-xs">Corporate Accounts & CDA</TabsTrigger>
                    <TabsTrigger value="rdtoh" className="text-xs">RDTOH & Dividend Release</TabsTrigger>
                    <TabsTrigger value="flowthrough" className="text-xs">Shareholder Flow-Through</TabsTrigger>
                    <TabsTrigger value="integration" className="text-xs">Integration vs Personal</TabsTrigger>
                  </TabsList>

                  {/* ── Tab 1: Corporate Accounts & CDA ── */}
                  <TabsContent value="waterfall" className="mt-4">
                    <Card>
                      <CardHeader className="pb-3">
                        <CardTitle className="text-base">CCPC Corporate Investment Tax & Account Allocation</CardTitle>
                        <CardDescription className="text-xs">
                          Realized capital gain split between tax-free Capital Dividend Account (CDA) and Aggregate Investment Income (AII)
                        </CardDescription>
                      </CardHeader>
                      <CardContent className="space-y-4">
                        <table className="w-full text-xs">
                          <tbody className="divide-y divide-border">
                            <tr className="bg-muted/40 font-semibold">
                              <td className="py-2 text-foreground">Gross Realized Capital Gain</td>
                              <td className="py-2 text-right num text-emerald-600 dark:text-emerald-400 font-bold">
                                +{formatCurrency(ccpcCalc.capitalGain, calc.currency)}
                              </td>
                            </tr>
                            <tr>
                              <td className="py-2 pl-4 text-emerald-700 dark:text-emerald-400">
                                ↳ 50% Non-Taxable Portion → <strong>Capital Dividend Account (CDA)</strong>
                              </td>
                              <td className="py-2 text-right num text-emerald-700 dark:text-emerald-400 font-semibold">
                                +{formatCurrency(ccpcCalc.cdaAddition, calc.currency)}
                              </td>
                            </tr>
                            <tr>
                              <td className="py-2 pl-4 text-amber-700 dark:text-amber-400">
                                ↳ 50% Taxable Capital Gain (AII)
                              </td>
                              <td className="py-2 text-right num text-amber-700 dark:text-amber-400 font-semibold">
                                {formatCurrency(ccpcCalc.taxableCapitalGain, calc.currency)}
                              </td>
                            </tr>
                            <tr className="bg-muted/20">
                              <td className="py-2 text-foreground">
                                Upfront Corporate Tax Payable ({ccpcCalc.corporateTaxRate.toFixed(2)}% on AII)
                              </td>
                              <td className="py-2 text-right num text-rose-600 font-bold">
                                −{formatCurrency(ccpcCalc.corporateTaxPayable, calc.currency)}
                              </td>
                            </tr>
                            <tr>
                              <td className="py-2 pl-4 text-muted-foreground">
                                ↳ Non-Refundable / Permanent Corp Tax (~{ccpcCalc.permanentCorporateTaxRate.toFixed(1)}% of gain)
                              </td>
                              <td className="py-2 text-right num text-rose-600">
                                −{formatCurrency(ccpcCalc.permanentCorporateTax, calc.currency)}
                              </td>
                            </tr>
                            <tr>
                              <td className="py-2 pl-4 text-blue-600 dark:text-blue-400 font-medium">
                                ↳ Refundable Part I Tax (credited to <strong>Non-Eligible RDTOH</strong> @ 30.67%)
                              </td>
                              <td className="py-2 text-right num text-blue-600 dark:text-blue-400 font-semibold">
                                +{formatCurrency(ccpcCalc.refundableTaxAddition, calc.currency)}
                              </td>
                            </tr>
                            <tr className="bg-muted/50 font-bold">
                              <td className="py-2 text-foreground">Cash Retained Inside Corp (before paying dividends)</td>
                              <td className="py-2 text-right num text-foreground text-sm">
                                {formatCurrency(ccpcCalc.corporateCashRetainedBeforeDividends, calc.currency)}
                              </td>
                            </tr>
                          </tbody>
                        </table>

                        <div className="rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 p-3 text-xs space-y-1">
                          <p className="font-semibold text-blue-900 dark:text-blue-200">Key Canadian Corporate Tax Concepts:</p>
                          <ul className="list-disc pl-4 space-y-1 text-blue-800 dark:text-blue-300 text-[11px]">
                            <li>
                              <strong>CDA (Capital Dividend Account):</strong> Under ITA s. 83(2), the non-taxable 50% ({formatCurrency(ccpcCalc.cdaAddition, calc.currency)}) can be paid out to Canadian resident shareholders as a <strong>tax-free capital dividend</strong> with zero personal tax.
                            </li>
                            <li>
                              <strong>Aggregate Investment Income (AII):</strong> Passive capital gains in a CCPC are taxed upfront at high rates ({ccpcCalc.corporateTaxRate.toFixed(2)}%) to eliminate tax deferral advantages over individuals.
                            </li>
                            <li>
                              <strong>Refundable Tax:</strong> 30 2/3% of the taxable gain is refunded to the corporation upon paying taxable dividends to shareholders.
                            </li>
                          </ul>
                        </div>
                      </CardContent>
                    </Card>
                  </TabsContent>

                  {/* ── Tab 2: RDTOH & Dividend Release ── */}
                  <TabsContent value="rdtoh" className="mt-4">
                    <Card>
                      <CardHeader className="pb-3">
                        <CardTitle className="text-base flex items-center justify-between">
                          <span>Refundable Dividend Tax on Hand (RDTOH) & Dividend Release</span>
                          <Badge variant="outline" className="text-xs">
                            Refund Rate: 38.33% ($1 refund per $2.61 dividend)
                          </Badge>
                        </CardTitle>
                        <CardDescription className="text-xs">
                          Minimum taxable dividends necessary to release 100% of refundable taxes back to the corporation (ITA s. 129(1))
                        </CardDescription>
                      </CardHeader>
                      <CardContent className="space-y-4">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          {/* nRDTOH Box */}
                          <div className="rounded-lg border p-4 bg-muted/20 space-y-3">
                            <div className="flex items-center justify-between">
                              <span className="font-bold text-sm">Non-Eligible RDTOH (nRDTOH)</span>
                              <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 border-0 text-[11px]">
                                Passive Capital Gains Pool
                              </Badge>
                            </div>
                            <div className="space-y-1 text-xs">
                              <div className="flex justify-between">
                                <span className="text-muted-foreground">New nRDTOH from this trade:</span>
                                <span className="num font-semibold text-blue-600">{formatCurrency(ccpcCalc.newNRdtoh, calc.currency)}</span>
                              </div>
                              {ccpcCalc.totalNRdtoh > ccpcCalc.newNRdtoh && (
                                <div className="flex justify-between">
                                  <span className="text-muted-foreground">Total nRDTOH (incl. opening):</span>
                                  <span className="num font-semibold">{formatCurrency(ccpcCalc.totalNRdtoh, calc.currency)}</span>
                                </div>
                              )}
                              <div className="flex justify-between pt-1 border-t">
                                <span className="font-semibold text-foreground">Min Non-Eligible Dividend needed:</span>
                                <span className="num font-bold text-amber-700 dark:text-amber-400">
                                  {formatCurrency(ccpcCalc.minNonEligibleDividendForNewRdtoh, calc.currency)}
                                </span>
                              </div>
                              <div className="flex justify-between">
                                <span className="text-muted-foreground">Corporate Refund received:</span>
                                <span className="num font-semibold text-emerald-600">
                                  +{formatCurrency(ccpcCalc.newNRdtoh, calc.currency)}
                                </span>
                              </div>
                            </div>
                            <div className="rounded bg-background p-2 border text-[11px] text-muted-foreground">
                              <strong>Rule:</strong> Under post-2019 CRA rules, nRDTOH can <strong>ONLY</strong> be refunded by paying <strong>Non-Eligible Dividends</strong>. Eligible dividends cannot release nRDTOH.
                            </div>
                          </div>

                          {/* eRDTOH & GRIP Box */}
                          <div className="rounded-lg border p-4 bg-muted/20 space-y-3">
                            <div className="flex items-center justify-between">
                              <span className="font-bold text-sm">Eligible RDTOH (eRDTOH) & GRIP</span>
                              <Badge className="bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300 border-0 text-[11px]">
                                General Rate Pool
                              </Badge>
                            </div>
                            <div className="space-y-1 text-xs">
                              <div className="flex justify-between">
                                <span className="text-muted-foreground">Existing eRDTOH balance:</span>
                                <span className="num font-semibold">{formatCurrency(ccpcCalc.existingERdtoh, calc.currency)}</span>
                              </div>
                              <div className="flex justify-between">
                                <span className="text-muted-foreground">Existing GRIP balance:</span>
                                <span className="num font-semibold">{formatCurrency(ccpcCalc.existingGrip, calc.currency)}</span>
                              </div>
                              <div className="flex justify-between pt-1 border-t">
                                <span className="font-semibold text-foreground">Max Eligible Dividend allowed:</span>
                                <span className="num font-bold text-blue-700 dark:text-blue-400">
                                  {formatCurrency(ccpcCalc.maxEligibleDividendFromGrip, calc.currency)}
                                </span>
                              </div>
                              <div className="flex justify-between">
                                <span className="text-muted-foreground">Corporate Refund from eRDTOH:</span>
                                <span className="num font-semibold text-emerald-600">
                                  +{formatCurrency(ccpcCalc.potentialERdtohRefund, calc.currency)}
                                </span>
                              </div>
                            </div>
                            <div className="rounded bg-background p-2 border text-[11px] text-muted-foreground">
                              <strong>Rule:</strong> Eligible dividends can only be paid if the corp has a positive <strong>GRIP</strong> balance, and eligible dividends can only release <strong>eRDTOH</strong>. Standard portfolio capital gains do not generate GRIP.
                            </div>
                          </div>
                        </div>

                        {/* Summary of Dividend Distribution Strategy */}
                        <div className="rounded-lg border border-border p-4 bg-card space-y-2">
                          <h4 className="font-semibold text-xs text-foreground">Optimal Distribution Strategy to Recover All Refundable Tax:</h4>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs pt-1">
                            <div className="p-3 bg-emerald-50 dark:bg-emerald-950/20 rounded border border-emerald-200 dark:border-emerald-900">
                              <p className="text-muted-foreground text-[10px]">1. Capital Dividend (Tax-Free)</p>
                              <p className="text-sm font-bold num text-emerald-700 dark:text-emerald-400 mt-0.5">
                                {formatCurrency(ccpcCalc.flowThrough.capitalDividend, calc.currency)}
                              </p>
                              <p className="text-[10px] text-muted-foreground">Released from CDA ($0 personal tax)</p>
                            </div>
                            <div className="p-3 bg-amber-50 dark:bg-amber-950/20 rounded border border-amber-200 dark:border-amber-900">
                              <p className="text-muted-foreground text-[10px]">2. Non-Eligible Dividend</p>
                              <p className="text-sm font-bold num text-amber-700 dark:text-amber-400 mt-0.5">
                                {formatCurrency(ccpcCalc.minNonEligibleDividendForNewRdtoh, calc.currency)}
                              </p>
                              <p className="text-[10px] text-muted-foreground">Releases {formatCurrency(ccpcCalc.newNRdtoh, calc.currency)} nRDTOH to corp</p>
                            </div>
                            <div className="p-3 bg-blue-50 dark:bg-blue-950/20 rounded border border-blue-200 dark:border-blue-900">
                              <p className="text-muted-foreground text-[10px]">3. Total Dividend Refund to Corp</p>
                              <p className="text-sm font-bold num text-blue-700 dark:text-blue-400 mt-0.5">
                                +{formatCurrency(ccpcCalc.newNRdtoh, calc.currency)}
                              </p>
                              <p className="text-[10px] text-muted-foreground">Cash returned to HoldCo bank account</p>
                            </div>
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  </TabsContent>

                  {/* ── Tab 3: Shareholder Flow-Through ── */}
                  <TabsContent value="flowthrough" className="mt-4">
                    <Card>
                      <CardHeader className="pb-3">
                        <CardTitle className="text-base">Complete Flow-Through: HoldCo to Shareholder Hands</CardTitle>
                        <CardDescription className="text-xs">
                          Cash flow after corporate tax, dividend refund, and personal taxes paid by shareholder
                        </CardDescription>
                      </CardHeader>
                      <CardContent className="space-y-4">
                        <table className="w-full text-xs">
                          <tbody className="divide-y divide-border">
                            <tr className="bg-muted/30">
                              <td className="py-2 font-medium">Return of Original Capital (ACB recovery)</td>
                              <td className="py-2 text-right num font-semibold">{formatCurrency(calc.acbRemoved, calc.currency)}</td>
                            </tr>
                            <tr>
                              <td className="py-2 font-medium text-emerald-700 dark:text-emerald-400">
                                Capital Dividend (from CDA — 100% Tax-Free)
                              </td>
                              <td className="py-2 text-right num font-semibold text-emerald-700 dark:text-emerald-400">
                                +{formatCurrency(ccpcCalc.flowThrough.capitalDividend, calc.currency)}
                              </td>
                            </tr>
                            <tr>
                              <td className="py-2 font-medium">
                                Non-Eligible Dividend (to release nRDTOH)
                              </td>
                              <td className="py-2 text-right num font-semibold">
                                +{formatCurrency(ccpcCalc.flowThrough.nonEligibleDividendPaid, calc.currency)}
                              </td>
                            </tr>
                            <tr>
                              <td className="py-2 pl-4 text-rose-600">
                                − Shareholder Personal Dividend Tax ({customNonEligibleDivRate.toFixed(1)}%)
                              </td>
                              <td className="py-2 text-right num text-rose-600">
                                −{formatCurrency(ccpcCalc.flowThrough.shareholderNonEligibleDivTax, calc.currency)}
                              </td>
                            </tr>
                            <tr className="bg-muted/20">
                              <td className="py-2 pl-4 text-muted-foreground">Net Cash from Non-Eligible Dividend</td>
                              <td className="py-2 text-right num font-semibold">
                                +{formatCurrency(ccpcCalc.flowThrough.shareholderNonEligibleDivNet, calc.currency)}
                              </td>
                            </tr>
                            {ccpcCalc.flowThrough.eligibleDividendPaid > 0 && (
                              <>
                                <tr>
                                  <td className="py-2 font-medium">
                                    Eligible Dividend (from GRIP / eRDTOH)
                                  </td>
                                  <td className="py-2 text-right num font-semibold">
                                    +{formatCurrency(ccpcCalc.flowThrough.eligibleDividendPaid, calc.currency)}
                                  </td>
                                </tr>
                                <tr>
                                  <td className="py-2 pl-4 text-rose-600">
                                    − Shareholder Personal Dividend Tax ({customEligibleDivRate.toFixed(1)}%)
                                  </td>
                                  <td className="py-2 text-right num text-rose-600">
                                    −{formatCurrency(ccpcCalc.flowThrough.shareholderEligibleDivTax, calc.currency)}
                                  </td>
                                </tr>
                              </>
                            )}
                            <tr className="bg-blue-50/80 dark:bg-blue-950/40 border-t-2 border-blue-200 dark:border-blue-900 font-extrabold text-sm">
                              <td className="py-3 text-blue-900 dark:text-blue-100">
                                Total Net Cash Received by Shareholder
                              </td>
                              <td className="py-3 text-right num text-blue-700 dark:text-blue-300 text-base">
                                {formatCurrency(ccpcCalc.flowThrough.netProceedsAfterAllTaxes, calc.currency)}
                              </td>
                            </tr>
                          </tbody>
                        </table>

                        <div className="grid grid-cols-2 gap-3 pt-2">
                          <div className="p-3 rounded-lg border bg-muted/20 text-xs space-y-1">
                            <span className="text-muted-foreground">Combined Total Tax Paid (Corp + Personal)</span>
                            <p className="text-base font-bold num text-rose-600">
                              {formatCurrency(ccpcCalc.flowThrough.totalTaxPaid, calc.currency)}
                            </p>
                            <p className="text-[10px] text-muted-foreground">
                              {ccpcCalc.flowThrough.effectiveCombinedTaxRateOnGain.toFixed(2)}% effective tax on capital gain
                            </p>
                          </div>

                          <div className="p-3 rounded-lg border bg-muted/20 text-xs space-y-1">
                            <span className="text-muted-foreground">Cash Left Inside HoldCo if Retained</span>
                            <p className="text-base font-bold num text-emerald-600">
                              {formatCurrency(ccpcCalc.corporateCashRetainedBeforeDividends, calc.currency)}
                            </p>
                            <p className="text-[10px] text-muted-foreground">
                              Available to reinvest before paying dividends
                            </p>
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  </TabsContent>

                  {/* ── Tab 4: Integration vs Personal ── */}
                  <TabsContent value="integration" className="mt-4">
                    <Card>
                      <CardHeader className="pb-3">
                        <CardTitle className="text-base">Canadian Tax Integration: HoldCo vs Personal Ownership</CardTitle>
                        <CardDescription className="text-xs">
                          Comparison between earning the capital gain directly in your personal account vs flowing through your CCPC HoldCo
                        </CardDescription>
                      </CardHeader>
                      <CardContent className="space-y-4">
                        <table className="w-full text-xs">
                          <thead>
                            <tr className="border-b bg-muted/50 text-left">
                              <th className="py-2 px-3 font-semibold">Metric</th>
                              <th className="py-2 px-3 text-right font-semibold">Direct Personal Ownership</th>
                              <th className="py-2 px-3 text-right font-semibold">CCPC HoldCo Flow-Through</th>
                              <th className="py-2 px-3 text-right font-semibold">Difference</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border">
                            <tr>
                              <td className="py-2.5 px-3 text-muted-foreground">Gross Capital Gain</td>
                              <td className="py-2.5 px-3 text-right num">{formatCurrency(calc.capitalGain, calc.currency)}</td>
                              <td className="py-2.5 px-3 text-right num">{formatCurrency(calc.capitalGain, calc.currency)}</td>
                              <td className="py-2.5 px-3 text-right num text-muted-foreground">$0.00</td>
                            </tr>
                            <tr>
                              <td className="py-2.5 px-3 text-muted-foreground">Taxable Capital Gain (50%)</td>
                              <td className="py-2.5 px-3 text-right num">{formatCurrency(calc.taxableGain, calc.currency)}</td>
                              <td className="py-2.5 px-3 text-right num">{formatCurrency(ccpcCalc.taxableCapitalGain, calc.currency)}</td>
                              <td className="py-2.5 px-3 text-right num text-muted-foreground">$0.00</td>
                            </tr>
                            <tr>
                              <td className="py-2.5 px-3 text-muted-foreground">Tax Paid</td>
                              <td className="py-2.5 px-3 text-right num text-rose-600 font-medium">
                                {formatCurrency(ccpcCalc.personalComparison.personalTaxOwing, calc.currency)}
                              </td>
                              <td className="py-2.5 px-3 text-right num text-rose-600 font-medium">
                                {formatCurrency(ccpcCalc.flowThrough.totalTaxPaid, calc.currency)}
                              </td>
                              <td className={cn(
                                'py-2.5 px-3 text-right num font-semibold',
                                ccpcCalc.personalComparison.integrationCostOrSavings > 0 ? 'text-rose-600' : 'text-emerald-600',
                              )}>
                                {ccpcCalc.personalComparison.integrationCostOrSavings > 0 ? '+' : ''}
                                {formatCurrency(ccpcCalc.personalComparison.integrationCostOrSavings, calc.currency)}
                              </td>
                            </tr>
                            <tr>
                              <td className="py-2.5 px-3 text-muted-foreground">Effective Tax Rate on Gain</td>
                              <td className="py-2.5 px-3 text-right num">
                                {ccpcCalc.personalComparison.personalEffectiveTaxRate.toFixed(2)}%
                              </td>
                              <td className="py-2.5 px-3 text-right num">
                                {ccpcCalc.flowThrough.effectiveCombinedTaxRateOnGain.toFixed(2)}%
                              </td>
                              <td className={cn(
                                'py-2.5 px-3 text-right num font-semibold',
                                ccpcCalc.personalComparison.integrationPercentageDifference > 0 ? 'text-rose-600' : 'text-emerald-600',
                              )}>
                                {ccpcCalc.personalComparison.integrationPercentageDifference > 0 ? '+' : ''}
                                {ccpcCalc.personalComparison.integrationPercentageDifference.toFixed(2)}%
                              </td>
                            </tr>
                            <tr className="bg-muted/40 font-bold text-sm">
                              <td className="py-3 px-3">Net Cash in Your Pocket</td>
                              <td className="py-3 px-3 text-right num text-emerald-600 dark:text-emerald-400">
                                {formatCurrency(ccpcCalc.personalComparison.personalNetProceeds, calc.currency)}
                              </td>
                              <td className="py-3 px-3 text-right num text-blue-600 dark:text-blue-400">
                                {formatCurrency(ccpcCalc.flowThrough.netProceedsAfterAllTaxes, calc.currency)}
                              </td>
                              <td className={cn(
                                'py-3 px-3 text-right num',
                                ccpcCalc.personalComparison.integrationCostOrSavings <= 0 ? 'text-emerald-600' : 'text-rose-600',
                              )}>
                                {ccpcCalc.personalComparison.integrationCostOrSavings <= 0 ? '+' : '−'}
                                {formatCurrency(Math.abs(ccpcCalc.personalComparison.integrationCostOrSavings), calc.currency)}
                              </td>
                            </tr>
                          </tbody>
                        </table>

                        <div className="rounded-lg bg-muted/30 border border-border p-3 text-xs space-y-1">
                          <p className="font-semibold">Why is there a difference? (Canadian Integration Theory):</p>
                          <p className="text-muted-foreground text-[11px]">
                            The Canadian tax system is designed around the principle of <em>integration</em> — a dollar earned through a corporation should ideally yield the same after-tax cash as a dollar earned directly by an individual.
                            Because provincial personal dividend tax credits do not perfectly match corporate tax rates, there is usually a modest integration slippage (typically 1% to 3%) on investment income flowing through a CCPC. However, holding investments in a corporation provides significant <strong>tax deferral</strong> advantages if capital is retained inside the HoldCo to compound rather than being distributed immediately.
                          </p>
                        </div>
                      </CardContent>
                    </Card>
                  </TabsContent>
                </Tabs>
              </div>
            )
          )}

          {/* After-tax summary banner */}
          <div className={cn(
            'rounded-xl border-2 p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4',
            calc.capitalGain > 0 ? 'border-emerald-200 bg-emerald-50 dark:bg-emerald-950/20 dark:border-emerald-900' : 'border-border bg-muted/30',
          )}>
            <div>
              <p className="text-sm font-semibold">
                {entityType === 'personal' ? 'After-Tax Proceeds Summary' : 'CCPC HoldCo Proceeds Summary'}
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                Selling {calc.qty.toFixed(4)} shares of {selected.sec!.symbol} at {formatCurrency(calc.price, calc.currency)} / share
                {' · ACB '} {formatCurrency(calc.avgCost, calc.currency)} / share
              </p>
            </div>
            <div className="flex items-center gap-6 sm:gap-8 flex-wrap sm:flex-nowrap">
              <div className="text-right">
                <p className="text-xs text-muted-foreground">Net proceeds</p>
                <p className="text-base sm:text-lg num font-bold">{formatCurrency(calc.proceeds, calc.currency)}</p>
              </div>
              <div className="text-right">
                <p className="text-xs text-muted-foreground">
                  {entityType === 'personal' ? 'Est. Tax' : 'Total Tax (Corp+Pers)'}
                </p>
                <p className="text-base sm:text-lg num font-bold text-rose-600">
                  −{formatCurrency(entityType === 'personal' ? calc.taxOwing : (ccpcCalc?.flowThrough.totalTaxPaid ?? 0), calc.currency)}
                </p>
              </div>
              <div className="text-right border-l border-border pl-6 sm:pl-8">
                <p className="text-xs text-muted-foreground">After-tax proceeds</p>
                <p className="text-xl sm:text-2xl num font-bold text-emerald-600 dark:text-emerald-400">
                  {formatCurrency(entityType === 'personal' ? calc.afterTax : (ccpcCalc?.flowThrough.netProceedsAfterAllTaxes ?? 0), calc.currency)}
                </p>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Empty state */}
      {!selected && (
        <div className="flex flex-col items-center justify-center py-20 text-muted-foreground gap-3">
          <Calculator className="h-12 w-12 opacity-20" />
          <p className="text-sm">Select a holding above to calculate your estimated capital gains tax</p>
        </div>
      )}
    </div>
  );
}
