type Listener = (val: boolean) => void;
const listeners = new Set<Listener>();

let showFullNumbers = typeof window !== 'undefined' 
  ? window.localStorage.getItem('finney_show_full_numbers') === 'true'
  : false;

export const numberPreferences = {
  getShowFullNumbers: () => showFullNumbers,
  setShowFullNumbers: (val: boolean) => {
    showFullNumbers = val;
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('finney_show_full_numbers', val ? 'true' : 'false');
    }
    listeners.forEach((listener) => listener(val));
  },
  subscribe: (listener: Listener) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
