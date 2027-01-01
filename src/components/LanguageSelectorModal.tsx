import { useMemo, useState } from 'react';
import { Check, Globe, Search, Sparkles, X } from 'lucide-react';
import { WORLD_LANGUAGES, useI18n } from '../lib/i18n';

interface LanguageSelectorModalProps {
  open: boolean;
  onClose: () => void;
}

export function LanguageSelectorModal({ open, onClose }: LanguageSelectorModalProps) {
  const { langCode, language, translating, setLanguage, t } = useI18n();
  const [query, setQuery] = useState('');

  const filteredLanguages = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return WORLD_LANGUAGES;
    return WORLD_LANGUAGES.filter(
      (l) =>
        l.code.toLowerCase().includes(q) ||
        l.name.toLowerCase().includes(q) ||
        l.nativeName.toLowerCase().includes(q),
    );
  }, [query]);

  const popularLanguages = useMemo(
    () => WORLD_LANGUAGES.filter((l) => l.popular),
    [],
  );

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-2xl bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-3xl p-5 sm:p-6 shadow-2xl space-y-4 my-auto">
        {/* Modal Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-[#0095F6]/12 border border-[#0095F6]/30 flex items-center justify-center shrink-0">
              <Globe className="w-5 h-5 text-[#0095F6]" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-extrabold text-[var(--nox-text)] truncate">
                {t('lang.modal_title')}
              </h2>
              <p className="text-xs text-[var(--nox-muted)]">
                {t('lang.modal_subtitle')} ({WORLD_LANGUAGES.length}+)
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={t('header.close')}
            className="min-h-[40px] min-w-[40px] rounded-full bg-[var(--nox-bg)] border border-[var(--nox-border)] flex items-center justify-center text-[var(--nox-muted)] hover:text-[var(--nox-text)] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Active Language Banner */}
        <div className="p-3 rounded-2xl bg-[var(--nox-bg)] border border-[var(--nox-border)] flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <span className="text-[var(--nox-muted)]">{t('lang.current')}:</span>
            <span className="font-bold text-[var(--nox-text)]">
              {language.nativeName} · {language.name}
            </span>
            <span className="font-mono-num text-[11px] text-[#0095F6] uppercase">
              ({language.code} · {language.dir.toUpperCase()})
            </span>
          </div>
          {translating && (
            <span className="inline-flex items-center gap-1.5 text-amber-500 font-semibold">
              <Sparkles className="w-3.5 h-3.5 animate-pulse" />
              {t('lang.translating')}
            </span>
          )}
        </div>

        {/* Search Input */}
        <div className="relative">
          <Search className="w-4 h-4 text-[var(--nox-muted)] absolute top-3 start-3.5 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('lang.search_placeholder')}
            className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] focus:border-[#0095F6] rounded-2xl ps-10 pe-4 py-2.5 text-xs text-[var(--nox-text)] placeholder:text-[var(--nox-muted)] outline-none"
          />
        </div>

        {/* Popular Languages Quick Pick */}
        {!query.trim() && (
          <div className="space-y-2">
            <div className="text-[11px] font-bold text-[var(--nox-muted)]">
              اللغات الأكثر استخداماً · Popular Languages
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {popularLanguages.map((l) => {
                const selected = l.code === langCode;
                return (
                  <button
                    key={l.code}
                    type="button"
                    onClick={() => {
                      setLanguage(l.code);
                      onClose();
                    }}
                    className={`p-2.5 rounded-2xl border text-start transition-all cursor-pointer flex items-center justify-between gap-2 ${
                      selected
                        ? 'bg-[#E1306C]/10 border-[#E1306C] text-[var(--nox-text)]'
                        : 'bg-[var(--nox-bg)] border-[var(--nox-border)] hover:border-[#0095F6] text-[var(--nox-text)]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold truncate">{l.nativeName}</div>
                      <div className="text-[10px] text-[var(--nox-muted)] truncate">
                        {l.name} · {l.code.toUpperCase()}
                      </div>
                    </div>
                    {selected && <Check className="w-3.5 h-3.5 text-[#E1306C] shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Complete World Languages Directory */}
        <div className="space-y-2">
          <div className="text-[11px] font-bold text-[var(--nox-muted)]">
            جميع لغات العالم · All World Languages ({filteredLanguages.length})
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 max-h-72 overflow-y-auto pe-1">
            {filteredLanguages.map((l) => {
              const selected = l.code === langCode;
              return (
                <button
                  key={l.code}
                  type="button"
                  onClick={() => {
                    setLanguage(l.code);
                    onClose();
                  }}
                  className={`p-2.5 rounded-xl border text-start transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                    selected
                      ? 'bg-[#0095F6]/12 border-[#0095F6]'
                      : 'bg-[var(--nox-bg)] border-[var(--nox-border)] hover:border-[#E1306C]/60'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[var(--nox-text)] truncate">{l.nativeName}</div>
                    <div className="text-[10px] text-[var(--nox-muted)] truncate">
                      {l.name} · <span className="font-mono-num uppercase">{l.code}</span> · {l.dir.toUpperCase()}
                    </div>
                  </div>
                  {selected && <Check className="w-3.5 h-3.5 text-[#0095F6] shrink-0" />}
                </button>
              );
            })}
            {filteredLanguages.length === 0 && (
              <p className="col-span-full text-center text-xs text-[var(--nox-muted)] py-6">
                لا توجد لغة مطابقة لبحثك.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
