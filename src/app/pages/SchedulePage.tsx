import { useEffect, useMemo, useState } from "react";
import { Calendar } from "lucide-react";
import { useLanguage } from "../contexts/LanguageContext";
import { type ActivityItem, fetchLatestActivity } from "../lib/activityFeed";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "../components/ui/dialog";

const JST_OFFSET_HOURS = 9;
const SCHEDULE_DAY_COUNT = 7;
const TIMELINE_STEP_HOURS = 2;
const timelineLocaleByLang = {
  ja: "ja-JP",
  en: "en-US",
  zh: "zh-CN",
  ko: "ko-KR",
} as const;
const offsetFromJstByLang = {
  ja: 0,
  en: -7,
  zh: -1,
  ko: 0,
} as const;
const fallbackIconImage = new URL("../assets/images/icon.webp", import.meta.url)
  .href;
const FALLBACK_DURATION_SECONDS = 2 * 60 * 60;
const modalCopyByLang = {
  ja: { start: "開始", end: "終了", open: "配信を開く" },
  en: { start: "Start", end: "End", open: "Open stream" },
  zh: { start: "开始", end: "结束", open: "打开直播" },
  ko: { start: "시작", end: "종료", open: "방송 열기" },
} as const;

type PastVideo = ActivityItem & { startHour: number; durationSeconds?: number };
type TimelineSegment = {
  video: PastVideo;
  startHour: number;
  endHour: number;
  showTitle: boolean;
  continuesFromPrevious: boolean;
  continuesToNext: boolean;
};
type TimelineConfig = {
  startHour: number;
  endHour: number;
  columns: number[];
  totalHours: number;
};

const FULL_DAY_TIMELINE: TimelineConfig = {
  startHour: 0,
  endHour: 24,
  columns: Array.from(
    { length: 24 / TIMELINE_STEP_HOURS + 1 },
    (_, index) => index * TIMELINE_STEP_HOURS,
  ),
  totalHours: 24,
};

function buildDayKey(timestamp: number): string {
  const d = new Date(timestamp);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function startOfDay(timestamp: number): number {
  const d = new Date(timestamp);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function startOfNextDay(timestamp: number): number {
  const d = new Date(timestamp);
  d.setHours(24, 0, 0, 0);
  return d.getTime();
}

function getBarDurationSeconds(durationSeconds: number | undefined): number {
  return Math.min(
    Math.max(getStreamDurationSeconds(durationSeconds), 30 * 60),
    12 * 60 * 60,
  );
}

function getLanguageShiftMs(
  language: keyof typeof timelineLocaleByLang,
): number {
  return offsetFromJstByLang[language] * 60 * 60 * 1000;
}

function formatHourLabel(baseHour: number): string {
  if (baseHour === 24) return "24:00";
  return `${baseHour}:00`;
}

function getTimezoneText(language: keyof typeof timelineLocaleByLang): string {
  const gmtOffset = JST_OFFSET_HOURS + offsetFromJstByLang[language];
  if (gmtOffset === 0) return "GMT+0";
  return gmtOffset > 0 ? `GMT+${gmtOffset}` : `GMT${gmtOffset}`;
}

function formatTimelineRowLabel(
  timestamp: number,
  language: keyof typeof timelineLocaleByLang,
) {
  const locale = timelineLocaleByLang[language];
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "short" }).format(
    timestamp,
  );
  const md = new Intl.DateTimeFormat(locale, {
    month: "numeric",
    day: "numeric",
  }).format(timestamp);
  return { weekday, monthDay: md };
}

function calcTimelineLeftPercent(
  startHour: number,
  timeline: TimelineConfig,
): number {
  return ((startHour - timeline.startHour) / timeline.totalHours) * 100;
}

function getStreamDurationSeconds(durationSeconds: number | undefined): number {
  return durationSeconds ?? FALLBACK_DURATION_SECONDS;
}

function calcTimelineWidthPercent(
  startHour: number,
  endHour: number,
  timeline: TimelineConfig,
): number {
  return ((endHour - startHour) / timeline.totalHours) * 100;
}

function formatStreamClock(
  timestamp: number,
  language: keyof typeof timelineLocaleByLang,
): string {
  const locale = timelineLocaleByLang[language];
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "short" }).format(
    timestamp,
  );
  const date = new Intl.DateTimeFormat(locale, {
    month: "numeric",
    day: "numeric",
  }).format(timestamp);
  const time = new Intl.DateTimeFormat(locale, {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(timestamp);
  const useFullWidthParens = language === "ja" || language === "zh";
  return useFullWidthParens
    ? `${date}（${weekday}） ${time}`
    : `${date} (${weekday}) ${time}`;
}

function ActivityThumbnail({
  src,
  alt,
  className,
}: {
  src: string;
  alt: string;
  className?: string;
}) {
  const [useFallback, setUseFallback] = useState(false);
  return (
    <img
      src={useFallback ? fallbackIconImage : src}
      alt={alt}
      onError={() => setUseFallback(true)}
      className={
        useFallback ? "h-full w-full object-contain p-2 bg-black/40" : className
      }
    />
  );
}

export default function SchedulePage() {
  const { t, language } = useLanguage();
  const [items, setItems] = useState<ActivityItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedError, setFeedError] = useState<string | undefined>();
  const [selectedVideo, setSelectedVideo] = useState<PastVideo | null>(null);
  const [activeVideoKey, setActiveVideoKey] = useState<string | null>(null);

  useEffect(() => {
    setSelectedVideo(null);
  }, [language]);

  useEffect(() => {
    const ac = new AbortController();
    setLoading(true);
    setFeedError(undefined);

    fetchLatestActivity(ac.signal)
      .then(({ items: latestItems, youtubeError, twitchError }) => {
        setItems(latestItems);
        if (youtubeError || twitchError) {
          setFeedError([youtubeError, twitchError].filter(Boolean).join(" / "));
        }
      })
      .catch((error: unknown) => {
        setItems([]);
        setFeedError(
          error instanceof Error
            ? error.message
            : "Failed to fetch activity feed.",
        );
      })
      .finally(() => {
        if (!ac.signal.aborted) setLoading(false);
      });

    return () => ac.abort();
  }, []);

  const groupedByDay = useMemo(() => {
    const now = Date.now();
    const shiftMs = getLanguageShiftMs(language);
    const todayStart = startOfDay(now + shiftMs);
    const rangeStartDate = new Date(todayStart);
    rangeStartDate.setDate(rangeStartDate.getDate() - (SCHEDULE_DAY_COUNT - 1));
    const rangeStart = rangeStartDate.getTime();
    const byDay = new Map<string, { date: number; segments: TimelineSegment[] }>();

    for (let i = 0; i < SCHEDULE_DAY_COUNT; i++) {
      const day = new Date(todayStart);
      day.setDate(day.getDate() - i);
      const date = startOfDay(day.getTime());
      byDay.set(buildDayKey(date), { date, segments: [] });
    }

    const addSegment = (dayTimestamp: number, segment: TimelineSegment) => {
      const key = buildDayKey(dayTimestamp);
      const group = byDay.get(key);
      if (!group) return;
      group.segments.push(segment);
    };

    for (const item of items) {
      if (item.publishedAt > now) continue;
      if (item.platform === "x") continue;
      if (!item.url.includes("youtube.com") && !item.url.includes("twitch.tv"))
        continue;
      const shiftedAt = item.publishedAt + shiftMs;
      if (shiftedAt < rangeStart) continue;
      const d = new Date(shiftedAt);
      const startHour = d.getHours() + d.getMinutes() / 60;
      const video: PastVideo = { ...item, publishedAt: shiftedAt, startHour };
      const endAt =
        shiftedAt + getBarDurationSeconds(item.durationSeconds) * 1000;
      const nextDayStart = startOfNextDay(shiftedAt);

      if (endAt <= nextDayStart) {
        const endHour = Math.min(
          24,
          startHour + getBarDurationSeconds(item.durationSeconds) / 3600,
        );
        addSegment(shiftedAt, {
          video,
          startHour,
          endHour,
          showTitle: true,
          continuesFromPrevious: false,
          continuesToNext: false,
        });
        continue;
      }

      const secondHours = (endAt - nextDayStart) / 3600000;
      addSegment(shiftedAt, {
        video,
        startHour,
        endHour: 24,
        showTitle: true,
        continuesFromPrevious: false,
        continuesToNext: secondHours > 0,
      });
      if (secondHours > 0) {
        addSegment(nextDayStart, {
          video,
          startHour: 0,
          endHour: Math.min(24, secondHours),
          showTitle: false,
          continuesFromPrevious: true,
          continuesToNext: false,
        });
      }
    }

    return Array.from(byDay.entries())
      .map(([key, group]) => ({
        key,
        date: group.date,
        segments: group.segments.sort((a, b) => b.startHour - a.startHour),
      }))
      .sort((a, b) => b.date - a.date);
  }, [items, language]);

  return (
    <div className="w-full max-w-5xl mx-auto px-4 py-16">
      <div className="flex items-center gap-3 mb-12">
        <div className="h-px flex-1 bg-gradient-to-r from-transparent via-primary to-transparent" />
        <h1 className="tracking-widest flex items-center gap-3">
          <Calendar className="w-8 h-8" />
          {t.schedule.title}
        </h1>
        <div className="h-px flex-1 bg-gradient-to-r from-primary via-primary to-transparent" />
      </div>

      <div className="liquid-glass-card bg-[#060b1c]/80 backdrop-blur-md rounded-lg border border-primary/30 p-6 md:p-8 shadow-xl shadow-primary/10">
        <h2 className="mb-8 text-center tracking-wider text-2xl font-semibold">
          過去の配信
        </h2>

        <div className="rounded-xl border border-primary/20 bg-[#050916]/80 overflow-hidden">
          <div>
            <div>
              <div className="grid grid-cols-[56px_1fr] sm:grid-cols-[80px_1fr] border-b border-primary/20 bg-white/5">
                <div className="px-2 py-3 text-xs sm:text-sm font-semibold text-muted-foreground bg-[#0a1124] border-r border-primary/15">
                  {getTimezoneText(language)}
                </div>
                <div className="relative h-11">
                  <div className="absolute inset-y-0 right-2 left-2 sm:right-3 sm:left-3">
                    {FULL_DAY_TIMELINE.columns.map((hour) => {
                      const leftPercent =
                        ((hour - FULL_DAY_TIMELINE.startHour) /
                          FULL_DAY_TIMELINE.totalHours) *
                        100;
                      const isStart = hour === FULL_DAY_TIMELINE.startHour;
                      const isEnd = hour === FULL_DAY_TIMELINE.endHour;
                      const hideOnNarrow =
                        !isStart && !isEnd && (hour % 4 !== 0 || hour >= 20);
                      return (
                        <div
                          key={hour}
                          className={
                            isStart
                              ? "absolute top-0 left-0 py-3 text-left text-[10px] sm:text-xs md:text-sm font-semibold text-muted-foreground"
                              : isEnd
                                ? "absolute top-0 right-0 py-3 text-right text-[10px] sm:text-xs md:text-sm font-semibold text-muted-foreground"
                                : `absolute top-0 py-3 -translate-x-1/2 text-[10px] sm:text-xs md:text-sm font-semibold text-muted-foreground ${hideOnNarrow ? "hidden md:block" : ""}`
                          }
                          style={
                            isStart || isEnd
                              ? undefined
                              : { left: `${leftPercent}%` }
                          }
                        >
                          {formatHourLabel(hour)}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {loading ? (
                <p className="py-14 text-center text-muted-foreground">
                  {t.activityFeed.loading}
                </p>
              ) : (
                <div>
                  {groupedByDay.map((group) => {
                    const rowLabel = formatTimelineRowLabel(
                      group.date,
                      language,
                    );
                    return (
                      <div
                        key={group.key}
                        className="grid grid-cols-[56px_1fr] sm:grid-cols-[80px_1fr] border-b border-primary/15 last:border-b-0"
                      >
                        <div className="px-2 py-4 text-center border-r border-primary/10 bg-[#08122a]">
                          <p className="text-sm font-semibold">
                            {rowLabel.weekday}
                          </p>
                          <p className="text-xs sm:text-sm text-muted-foreground">
                            {rowLabel.monthDay}
                          </p>
                        </div>
                        <div className="relative py-3">
                          <div className="pointer-events-none absolute inset-y-0 right-2 left-2 sm:right-3 sm:left-3">
                            {FULL_DAY_TIMELINE.columns.map((hour) => {
                              if (
                                hour === FULL_DAY_TIMELINE.startHour ||
                                hour === FULL_DAY_TIMELINE.endHour
                              ) {
                                return null;
                              }
                              const leftPercent =
                                ((hour - FULL_DAY_TIMELINE.startHour) /
                                  FULL_DAY_TIMELINE.totalHours) *
                                100;
                              return (
                                <div
                                  key={hour}
                                  className="absolute inset-y-0 border-l border-primary/10"
                                  style={{ left: `${leftPercent}%` }}
                                />
                              );
                            })}
                          </div>

                          <div className="relative mx-2 sm:mx-3 min-h-7 space-y-1">
                            {group.segments.map((segment) => {
                              const leftPercent = Math.min(
                                Math.max(
                                  calcTimelineLeftPercent(
                                    segment.startHour,
                                    FULL_DAY_TIMELINE,
                                  ),
                                  0,
                                ),
                                100,
                              );
                              const widthPercent = Math.min(
                                calcTimelineWidthPercent(
                                  segment.startHour,
                                  segment.endHour,
                                  FULL_DAY_TIMELINE,
                                ),
                                100 - leftPercent,
                              );
                              const radiusClass = segment.continuesFromPrevious
                                ? "rounded-r-md"
                                : segment.continuesToNext
                                  ? "rounded-l-md"
                                  : "rounded-md";
                              const joinBorderClass = segment.continuesFromPrevious
                                ? "border-l-0"
                                : segment.continuesToNext
                                  ? "border-r-0"
                                  : "";
                              const videoKey = `${segment.video.platform}-${segment.video.id}`;
                              const isActive = activeVideoKey === videoKey;
                              return (
                                <button
                                  key={`${videoKey}-${group.key}`}
                                  type="button"
                                  title={segment.video.title}
                                  onClick={() => setSelectedVideo(segment.video)}
                                  onMouseEnter={() => setActiveVideoKey(videoKey)}
                                  onMouseLeave={() => setActiveVideoKey(null)}
                                  onFocus={() => setActiveVideoKey(videoKey)}
                                  onBlur={() => setActiveVideoKey(null)}
                                  className={`block h-7 overflow-hidden border text-left transition-colors ${radiusClass} ${joinBorderClass} ${
                                    isActive
                                      ? "border-primary/60 bg-primary/40"
                                      : "border-primary/40 bg-primary/25"
                                  }`}
                                  style={{
                                    marginLeft: `${leftPercent}%`,
                                    width: `${Math.min(Math.max(widthPercent, 1.5), 100 - leftPercent)}%`,
                                  }}
                                >
                                  <span className="block truncate px-1.5 text-[10px] leading-7 sm:text-xs">
                                    {segment.showTitle ? segment.video.title : ""}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="mt-6 text-center min-h-6">
          {feedError ? (
            <p className="text-xs text-destructive/90 break-words font-mono">
              {feedError}
            </p>
          ) : (
            <span className="text-xs text-muted-foreground">
              last 7 days / video archive
            </span>
          )}
        </div>
      </div>

      <Dialog
        open={selectedVideo !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedVideo(null);
        }}
      >
        <DialogContent className="bg-[#060b1c] border-primary/30 sm:max-w-md">
          {selectedVideo && (
            <>
              <DialogHeader>
                <DialogTitle className="pr-6 text-left leading-snug">
                  {selectedVideo.title}
                </DialogTitle>
              </DialogHeader>
              <div className="overflow-hidden rounded-md border border-primary/20 bg-black/40">
                <ActivityThumbnail
                  src={selectedVideo.thumbnail ?? fallbackIconImage}
                  alt=""
                  className="aspect-video w-full object-cover"
                />
              </div>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
                <dt className="text-muted-foreground">
                  {modalCopyByLang[language].start}
                </dt>
                <dd>
                  {formatStreamClock(selectedVideo.publishedAt, language)}
                </dd>
                <dt className="text-muted-foreground">
                  {modalCopyByLang[language].end}
                </dt>
                <dd>
                  {(() => {
                    const endAt =
                      selectedVideo.publishedAt +
                      getStreamDurationSeconds(selectedVideo.durationSeconds) *
                        1000;
                    return formatStreamClock(endAt, language);
                  })()}
                </dd>
              </dl>
              <a
                href={selectedVideo.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex w-full items-center justify-center rounded-lg border border-primary/50 bg-gradient-to-r from-primary to-primary/80 px-6 py-3 text-sm tracking-widest text-white shadow-lg shadow-primary/30 transition-all duration-300 hover:-translate-y-1 hover:from-primary/90 hover:to-primary/70 hover:shadow-xl hover:shadow-primary/40"
              >
                {modalCopyByLang[language].open}
              </a>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
