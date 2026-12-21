import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { emit, listen } from "@tauri-apps/api/event";
import en from "./i18n/en";

export type Language = "zh" | "en";
type Vars = Record<string, string | number>;
type I18nValue = {
  language: Language;
  setLanguage: (language: Language) => void;
  t: (source: string, vars?: Vars) => string;
};

const STORAGE_KEY = "senmusic.language";
const CHANGE_EVENT = "tora-language-changed";

function readLanguage(): Language {
  try {
    return localStorage.getItem(STORAGE_KEY) === "en" ? "en" : "zh";
  } catch {
    return "zh";
  }
}

export function translate(language: Language, source: string, vars?: Vars): string {
  let text = language === "en" ? en[source] ?? source : source;
  if (vars) {
    for (const [key, value] of Object.entries(vars)) {
      text = text.split(`{${key}}`).join(String(value));
    }
  }
  return text;
}

const I18nContext = createContext<I18nValue>({
  language: "zh",
  setLanguage: () => {},
  t: (source, vars) => translate("zh", source, vars),
});

export function I18nProvider({ children }: { children: ReactNode }) {
  const [language, setLanguageState] = useState<Language>(readLanguage);

  const setLanguage = useCallback((next: Language) => {
    setLanguageState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      /* localStorage may be unavailable */
    }
    emit(CHANGE_EVENT, next).catch(() => {});
  }, []);

  useEffect(() => {
    document.documentElement.lang = language === "en" ? "en" : "zh-CN";
  }, [language]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let disposed = false;
    listen<Language>(CHANGE_EVENT, (event) => {
      if (event.payload === "zh" || event.payload === "en") setLanguageState(event.payload);
    }).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    }).catch(() => {});
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY) setLanguageState(event.newValue === "en" ? "en" : "zh");
    };
    window.addEventListener("storage", onStorage);
    return () => {
      disposed = true;
      unlisten?.();
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const value = useMemo<I18nValue>(() => ({
    language,
    setLanguage,
    t: (source, vars) => translate(language, source, vars),
  }), [language, setLanguage]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  return useContext(I18nContext);
}
