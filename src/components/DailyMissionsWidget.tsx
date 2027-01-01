import { useState } from 'react';
import { CheckCircle2, Gift, Sparkles, X } from 'lucide-react';
import type {
  NoxDailyRewardsSnapshot,
  NoxModuleKey,
  NoxSessionUser,
} from '../types/nox';
import {
  DAILY_APP_GIFT_NXC,
  claimDailyCheckInReward,
  type RewardClaimOutcome,
} from '../services/noxData';
import { playJackpotChime } from '../lib/noxSound';
import { useI18n } from '../lib/i18n';

interface DailyMissionsWidgetProps {
  session: NoxSessionUser;
  snapshot: NoxDailyRewardsSnapshot;
  variant?: 'sidebar' | 'panel' | 'modal';
  onOpenModal?: () => void;
  onCloseModal?: () => void;
  onNavigateModule: (module: NoxModuleKey) => void;
  onRewardApplied: (outcome: RewardClaimOutcome) => void;
}

export function DailyMissionsWidget({
  session,
  snapshot,
  variant = 'sidebar',
  onOpenModal,
  onCloseModal,
  onRewardApplied,
}: DailyMissionsWidgetProps) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const handleClaimDailyGift = async () => {
    if (snapshot.checkedInToday || busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      const outcome = await claimDailyCheckInReward(session);
      playJackpotChime();
      setFeedback(t('gift.claimed_toast'));
      onRewardApplied(outcome);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'تعذر استلام هدية اليوم.');
    } finally {
      setBusy(false);
    }
  };

  if (variant === 'sidebar') {
    return (
      <div className="bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-2xl p-4 space-y-3 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-amber-500/20 to-[#E1306C]/20 border border-amber-400/35 flex items-center justify-center shrink-0">
              <Gift className="w-4 h-4 text-amber-500" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-[var(--nox-text)] truncate">{t('gift.title')}</h2>
              <div className="text-[11px] text-[var(--nox-muted)] font-mono-num">
                +{DAILY_APP_GIFT_NXC} NXC · يومياً
              </div>
            </div>
          </div>
          {onOpenModal && (
            <button
              type="button"
              onClick={onOpenModal}
              className="text-xs font-bold text-[#E1306C] hover:underline cursor-pointer shrink-0"
            >
              التفاصيل
            </button>
          )}
        </div>

        <div className="p-3 rounded-xl bg-[var(--nox-bg)] border border-[var(--nox-border)] space-y-2.5">
          <p className="text-[11px] text-[var(--nox-muted)] leading-relaxed">{t('gift.desc')}</p>
          <button
            type="button"
            disabled={snapshot.checkedInToday || busy}
            onClick={handleClaimDailyGift}
            className={`w-full min-h-[40px] px-4 rounded-full text-xs font-extrabold cursor-pointer transition-all inline-flex items-center justify-center gap-2 ${
              snapshot.checkedInToday
                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 cursor-default'
                : 'bg-nox-gradient text-white shadow-sm hover:opacity-95'
            }`}
          >
            {snapshot.checkedInToday ? (
              <>
                <CheckCircle2 className="w-4 h-4" />
                <span>{t('gift.claimed_btn')}</span>
              </>
            ) : (
              <>
                <Gift className="w-4 h-4" />
                <span>{busy ? t('common.loading') : t('gift.claim_btn')}</span>
              </>
            )}
          </button>
        </div>

        {feedback && (
          <div className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 rounded-xl px-3 py-2">
            {feedback}
          </div>
        )}
      </div>
    );
  }

  const contentBody = (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-amber-400/25 to-pink-500/25 border border-amber-400/40 flex items-center justify-center shrink-0">
            <Gift className="w-6 h-6 text-amber-400" />
          </div>
          <div>
            <h3 className="text-base sm:text-lg font-extrabold text-[var(--nox-text)]">{t('gift.title')}</h3>
            <p className="text-xs text-[var(--nox-muted)]">{t('gift.subtitle')}</p>
          </div>
        </div>
        {variant === 'modal' && onCloseModal && (
          <button
            type="button"
            onClick={onCloseModal}
            className="min-h-[40px] min-w-[40px] rounded-full bg-[var(--nox-bg)] border border-[var(--nox-border)] flex items-center justify-center text-[var(--nox-muted)] hover:text-[var(--nox-text)] cursor-pointer"
            aria-label={t('header.close')}
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {feedback && (
        <div className="p-3 rounded-2xl bg-emerald-500/15 border border-emerald-500/35 text-xs font-bold text-emerald-700 dark:text-emerald-300 flex items-center justify-between">
          <span>{feedback}</span>
          <Sparkles className="w-4 h-4 shrink-0" />
        </div>
      )}

      <div className="rounded-3xl bg-[var(--nox-bg)] border border-amber-400/35 p-6 text-center space-y-4">
        <div className="text-3xl font-black font-mono-num text-nox-gradient">
          +{DAILY_APP_GIFT_NXC} NXC
        </div>
        <div className="text-xs font-bold text-[var(--nox-text)]">{t('gift.amount_line')}</div>
        <p className="text-xs text-[var(--nox-muted)] max-w-md mx-auto leading-relaxed">{t('gift.desc')}</p>

        <button
          type="button"
          disabled={snapshot.checkedInToday || busy}
          onClick={handleClaimDailyGift}
          className={`min-h-[46px] px-8 rounded-full text-xs sm:text-sm font-extrabold cursor-pointer transition-all inline-flex items-center justify-center gap-2 ${
            snapshot.checkedInToday
              ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 cursor-default'
              : 'bg-nox-gradient text-white shadow-lg hover:opacity-95'
          }`}
        >
          {snapshot.checkedInToday ? (
            <>
              <CheckCircle2 className="w-4 h-4" />
              <span>{t('gift.claimed_btn')}</span>
            </>
          ) : (
            <>
              <Gift className="w-4 h-4" />
              <span>{busy ? t('common.loading') : t('gift.claim_btn')}</span>
            </>
          )}
        </button>
      </div>
    </div>
  );

  if (variant === 'modal') {
    return (
      <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
        <div className="w-full max-w-lg bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-3xl p-5 sm:p-6 shadow-2xl my-auto">
          {contentBody}
        </div>
      </div>
    );
  }

  return (
    <div className="bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-3xl p-4 sm:p-6 shadow-xl">
      {contentBody}
    </div>
  );
}
