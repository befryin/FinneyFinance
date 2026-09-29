// Canadian Controlled Private Corporation (CCPC) tax rules and rates for passive investment income
// Follows Income Tax Act (ITA) sections 89(1), 123.3, 129(1), 129(3), 83(2)

export interface CcpcProvincialRate {
  label: string;
  // Combined federal (38.67% = 38% basic - 10% abatement + 10.67% ART) + provincial general corporate rate on AII
  corporateAiiRate: number;
  // Top combined federal + provincial marginal personal tax rate on non-eligible dividends (~2024)
  personalNonEligibleDivRate: number;
  // Top combined federal + provincial marginal personal tax rate on eligible dividends (~2024)
  personalEligibleDivRate: number;
}

export const CCPC_PROVINCE_RATES: Record<string, CcpcProvincialRate> = {
  custom: {
    label: 'Custom rate',
    corporateAiiRate: 50.17,
    personalNonEligibleDivRate: 47.74,
    personalEligibleDivRate: 39.34,
  },
  AB: {
    label: 'Alberta',
    corporateAiiRate: 46.67, // Fed 38.67% + Prov 8.0%
    personalNonEligibleDivRate: 42.31,
    personalEligibleDivRate: 34.31,
  },
  BC: {
    label: 'British Columbia',
    corporateAiiRate: 50.67, // Fed 38.67% + Prov 12.0%
    personalNonEligibleDivRate: 48.89,
    personalEligibleDivRate: 36.54,
  },
  MB: {
    label: 'Manitoba',
    corporateAiiRate: 50.67, // Fed 38.67% + Prov 12.0%
    personalNonEligibleDivRate: 46.67,
    personalEligibleDivRate: 37.78,
  },
  NB: {
    label: 'New Brunswick',
    corporateAiiRate: 52.67, // Fed 38.67% + Prov 14.0%
    personalNonEligibleDivRate: 47.75,
    personalEligibleDivRate: 33.51,
  },
  NL: {
    label: 'Newfoundland & Labrador',
    corporateAiiRate: 53.67, // Fed 38.67% + Prov 15.0%
    personalNonEligibleDivRate: 48.96,
    personalEligibleDivRate: 46.20,
  },
  NS: {
    label: 'Nova Scotia',
    corporateAiiRate: 52.67, // Fed 38.67% + Prov 14.0%
    personalNonEligibleDivRate: 48.28,
    personalEligibleDivRate: 41.58,
  },
  NT: {
    label: 'Northwest Territories',
    corporateAiiRate: 50.17, // Fed 38.67% + Prov 11.5%
    personalNonEligibleDivRate: 36.82,
    personalEligibleDivRate: 28.33,
  },
  NU: {
    label: 'Nunavut',
    corporateAiiRate: 50.67, // Fed 38.67% + Prov 12.0%
    personalNonEligibleDivRate: 37.79,
    personalEligibleDivRate: 33.08,
  },
  ON: {
    label: 'Ontario',
    corporateAiiRate: 50.17, // Fed 38.67% + Prov 11.5%
    personalNonEligibleDivRate: 47.74,
    personalEligibleDivRate: 39.34,
  },
  PE: {
    label: 'Prince Edward Island',
    corporateAiiRate: 54.67, // Fed 38.67% + Prov 16.0%
    personalNonEligibleDivRate: 47.05,
    personalEligibleDivRate: 34.22,
  },
  QC: {
    label: 'Quebec',
    corporateAiiRate: 50.17, // Fed 38.67% + Prov 11.5%
    personalNonEligibleDivRate: 48.02,
    personalEligibleDivRate: 40.11,
  },
  SK: {
    label: 'Saskatchewan',
    corporateAiiRate: 50.67, // Fed 38.67% + Prov 12.0%
    personalNonEligibleDivRate: 41.82,
    personalEligibleDivRate: 29.64,
  },
  YT: {
    label: 'Yukon',
    corporateAiiRate: 50.67, // Fed 38.67% + Prov 12.0%
    personalNonEligibleDivRate: 44.04,
    personalEligibleDivRate: 28.93,
  },
};

// CRA statutory rates for RDTOH & Dividend Refunds
export const RDTOH_ADDITION_RATE = 30.6667 / 100; // 30 2/3% of Taxable Capital Gain (Part I refundable tax)
export const DIVIDEND_REFUND_RATE = 38.3333 / 100; // 38 1/3% refund per dollar of taxable dividend paid
export const DIVIDEND_TO_REFUND_FACTOR = 1 / DIVIDEND_REFUND_RATE; // ~$2.6087 dividend per $1 refund

export interface CcpcTaxInputs {
  capitalGain: number; // Realized capital gain from sale
  proceeds: number; // Net proceeds from sale
  acbRemoved: number; // ACB recovered
  corporateAiiRate: number; // % (e.g. 50.17)
  personalNonEligibleDivRate: number; // % (e.g. 47.74)
  personalEligibleDivRate: number; // % (e.g. 39.34)
  personalCapitalGainsRate: number; // % personal marginal rate on capital gains (for comparison)
  existingNRdtoh?: number; // Pre-existing Non-Eligible RDTOH balance
  existingERdtoh?: number; // Pre-existing Eligible RDTOH balance
  existingGrip?: number; // Pre-existing General Rate Income Pool balance
  distributeImmediately?: boolean; // Whether shareholder takes immediate dividend distribution
}

export interface CcpcTaxResults {
  // Capital Gain Split
  capitalGain: number;
  cdaAddition: number; // 50% non-taxable portion credited to Capital Dividend Account
  taxableCapitalGain: number; // 50% taxable portion (AII)

  // Corporate Level Tax
  corporateTaxRate: number;
  corporateTaxPayable: number; // Upfront corporate tax on TCG
  refundableTaxAddition: number; // Added to nRDTOH (30 2/3% of TCG)
  permanentCorporateTax: number; // Non-refundable portion (e.g. ~19.5% in ON)
  permanentCorporateTaxRate: number; // %

  // RDTOH Balances
  newNRdtoh: number; // From this trade
  totalNRdtoh: number; // Including pre-existing
  existingERdtoh: number;
  existingGrip: number;

  // Minimum Dividends Necessary to Release Refundable Tax
  // (nRDTOH can ONLY be refunded by Non-Eligible dividends)
  minNonEligibleDividendForNewRdtoh: number;
  minNonEligibleDividendForTotalRdtoh: number;
  // (eRDTOH can be refunded by Eligible dividends up to GRIP)
  maxEligibleDividendFromGrip: number;
  minEligibleDividendForERdtoh: number;

  // Dividend Refund Generated
  potentialNRdtohRefund: number;
  potentialERdtohRefund: number;
  totalPotentialRefund: number;

  // Corporate Retained Scenario (Corporate Deferral)
  corporateCashRetainedBeforeDividends: number; // Net proceeds minus corporate tax
  corporateCashRetainedAfterRefund: number; // After paying min non-eligible dividend and receiving refund

  // Shareholder Flow-Through Scenario (Full Integrated Distribution)
  flowThrough: {
    capitalDividend: number; // Tax-free from CDA
    capitalDividendTax: number; // $0!
    nonEligibleDividendPaid: number; // Minimum needed to release nRDTOH
    shareholderNonEligibleDivTax: number;
    shareholderNonEligibleDivNet: number;
    eligibleDividendPaid: number; // Up to available GRIP to release eRDTOH
    shareholderEligibleDivTax: number;
    shareholderEligibleDivNet: number;
    totalDividendsPaid: number;
    totalPersonalTax: number;
    totalCashReceivedByShareholder: number; // Capital dividend + Net taxable dividends + ACB recovery
    netProceedsAfterAllTaxes: number;
    effectiveCombinedTaxRateOnGain: number; // (Permanent Corp Tax + Personal Tax) / Gain
    totalTaxPaid: number; // Permanent Corp Tax + Personal Tax
  };

  // Integration Comparison vs Direct Personal Ownership
  personalComparison: {
    personalTaxOwing: number;
    personalNetProceeds: number;
    personalEffectiveTaxRate: number;
    // Integration Cost (Slippage) or Benefit: Corporate total tax - Personal tax
    integrationCostOrSavings: number; // positive = personal is better, negative = corp is better
    integrationPercentageDifference: number; // % difference relative to gain
  };
}

export function calculateCcpcInvestmentTax(inputs: CcpcTaxInputs): CcpcTaxResults {
  const {
    capitalGain,
    proceeds,
    acbRemoved,
    corporateAiiRate,
    personalNonEligibleDivRate,
    personalEligibleDivRate,
    personalCapitalGainsRate,
    existingNRdtoh = 0,
    existingERdtoh = 0,
    existingGrip = 0,
  } = inputs;

  const gain = Math.max(0, capitalGain);

  // 1. Capital gain split: 50% non-taxable (CDA), 50% taxable (TCG)
  const cdaAddition = gain * 0.5;
  const taxableCapitalGain = gain * 0.5;

  // 2. Corporate Tax on AII
  const corpTaxRateDecimal = corporateAiiRate / 100;
  const corporateTaxPayable = taxableCapitalGain * corpTaxRateDecimal;

  // 3. Refundable Tax (added to nRDTOH: 30 2/3% of TCG)
  const refundableTaxAddition = taxableCapitalGain * RDTOH_ADDITION_RATE;
  const permanentCorporateTax = Math.max(0, corporateTaxPayable - refundableTaxAddition);
  const permanentCorporateTaxRate = gain > 0 ? (permanentCorporateTax / gain) * 100 : 0;

  // 4. RDTOH Pool tracking
  const newNRdtoh = refundableTaxAddition;
  const totalNRdtoh = existingNRdtoh + newNRdtoh;

  // 5. Minimum Dividends to Release Refundable Tax
  // Section 129(1): Refund is $38.33 per $100 dividend. So Dividend = Refund / 0.383333
  const minNonEligibleDividendForNewRdtoh = newNRdtoh * DIVIDEND_TO_REFUND_FACTOR;
  const minNonEligibleDividendForTotalRdtoh = totalNRdtoh * DIVIDEND_TO_REFUND_FACTOR;

  // Eligible dividends can only release eRDTOH, and cannot exceed GRIP
  const minEligibleDividendForERdtoh = existingERdtoh * DIVIDEND_TO_REFUND_FACTOR;
  const maxEligibleDividendFromGrip = Math.min(minEligibleDividendForERdtoh, Math.max(0, existingGrip));

  const potentialNRdtohRefund = Math.min(totalNRdtoh, minNonEligibleDividendForTotalRdtoh * DIVIDEND_REFUND_RATE);
  const potentialERdtohRefund = Math.min(existingERdtoh, maxEligibleDividendFromGrip * DIVIDEND_REFUND_RATE);
  const totalPotentialRefund = potentialNRdtohRefund + potentialERdtohRefund;

  // 6. Corporate Retained Cash Scenarios
  // Initial cash left inside corp after trade proceeds and upfront corporate tax
  const corporateCashRetainedBeforeDividends = Math.max(0, proceeds - corporateTaxPayable);

  // 7. Full Flow-Through Integration Analysis
  // Step A: Tax-free Capital Dividend from CDA
  const capitalDividend = cdaAddition;
  const capitalDividendTax = 0;

  // Step B: Pay Non-Eligible Dividend to release new nRDTOH (or total nRDTOH)
  const nonEligibleDividendPaid = minNonEligibleDividendForNewRdtoh;
  const persNonEligRateDecimal = personalNonEligibleDivRate / 100;
  const shareholderNonEligibleDivTax = nonEligibleDividendPaid * persNonEligRateDecimal;
  const shareholderNonEligibleDivNet = nonEligibleDividendPaid - shareholderNonEligibleDivTax;

  // Step C: Pay Eligible Dividend if eRDTOH and GRIP exist
  const eligibleDividendPaid = maxEligibleDividendFromGrip;
  const persEligRateDecimal = personalEligibleDivRate / 100;
  const shareholderEligibleDivTax = eligibleDividendPaid * persEligRateDecimal;
  const shareholderEligibleDivNet = eligibleDividendPaid - shareholderEligibleDivTax;

  const totalDividendsPaid = capitalDividend + nonEligibleDividendPaid + eligibleDividendPaid;
  const totalPersonalTax = shareholderNonEligibleDivTax + shareholderEligibleDivTax;

  // Net cash received by shareholder:
  // Recovery of original capital (ACB) + Tax-Free CDA + Net taxable dividends
  const totalCashReceivedByShareholder = acbRemoved + capitalDividend + shareholderNonEligibleDivNet + shareholderEligibleDivNet;
  const netProceedsAfterAllTaxes = totalCashReceivedByShareholder;

  // Total tax paid across both corporate & personal:
  // Corporate permanent tax + personal dividend taxes
  const totalTaxPaid = permanentCorporateTax + totalPersonalTax;
  const effectiveCombinedTaxRateOnGain = gain > 0 ? (totalTaxPaid / gain) * 100 : 0;

  // Cash retained inside corp if min non-eligible dividend is paid and refund received
  const corporateCashRetainedAfterRefund = Math.max(
    0,
    corporateCashRetainedBeforeDividends - nonEligibleDividendPaid + potentialNRdtohRefund
  );

  // 8. Direct Personal Ownership Comparison
  const personalMarginalRateDecimal = personalCapitalGainsRate / 100;
  const personalTaxableGain = gain * 0.5;
  const personalTaxOwing = personalTaxableGain * personalMarginalRateDecimal;
  const personalNetProceeds = proceeds - personalTaxOwing;
  const personalEffectiveTaxRate = gain > 0 ? (personalTaxOwing / gain) * 100 : 0;

  const integrationCostOrSavings = totalTaxPaid - personalTaxOwing; // positive = corp has integration drag, negative = corp saves
  const integrationPercentageDifference = gain > 0 ? (integrationCostOrSavings / gain) * 100 : 0;

  return {
    capitalGain: gain,
    cdaAddition,
    taxableCapitalGain,
    corporateTaxRate: corporateAiiRate,
    corporateTaxPayable,
    refundableTaxAddition,
    permanentCorporateTax,
    permanentCorporateTaxRate,
    newNRdtoh,
    totalNRdtoh,
    existingERdtoh,
    existingGrip,
    minNonEligibleDividendForNewRdtoh,
    minNonEligibleDividendForTotalRdtoh,
    maxEligibleDividendFromGrip,
    minEligibleDividendForERdtoh,
    potentialNRdtohRefund,
    potentialERdtohRefund,
    totalPotentialRefund,
    corporateCashRetainedBeforeDividends,
    corporateCashRetainedAfterRefund,
    flowThrough: {
      capitalDividend,
      capitalDividendTax,
      nonEligibleDividendPaid,
      shareholderNonEligibleDivTax,
      shareholderNonEligibleDivNet,
      eligibleDividendPaid,
      shareholderEligibleDivTax,
      shareholderEligibleDivNet,
      totalDividendsPaid,
      totalPersonalTax,
      totalCashReceivedByShareholder,
      netProceedsAfterAllTaxes,
      effectiveCombinedTaxRateOnGain,
      totalTaxPaid,
    },
    personalComparison: {
      personalTaxOwing,
      personalNetProceeds,
      personalEffectiveTaxRate,
      integrationCostOrSavings,
      integrationPercentageDifference,
    },
  };
}
