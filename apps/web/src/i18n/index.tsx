import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { detectLocale, TRANSLATIONS, type Locale, type Translations } from './translations';

interface I18nContextValue {
  locale: Locale;
  setLocale: (next: Locale, persistLocal?: boolean) => void;
  t: Translations;
}

const I18nContext = createContext<I18nContextValue>({
  locale: 'en',
  setLocale: () => {},
  t: TRANSLATIONS.en,
});

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(() => detectLocale());

  const setLocale = useCallback((next: Locale, persistLocal = true) => {
    if (!(next in TRANSLATIONS)) return;
    setLocaleState(next);
    if (persistLocal) {
      try {
        window.localStorage.setItem('razored-locale', next);
      } catch {
        // ignore storage errors
      }
    }
  }, []);

  return (
    <I18nContext.Provider value={{ locale, setLocale, t: TRANSLATIONS[locale] }}>
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n() {
  return useContext(I18nContext);
}

export { LOCALE_NAMES, type Locale } from './translations';
