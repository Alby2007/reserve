export type AutosaveFireResult = 'saved' | 'unchanged' | 'failed' | 'in-flight';

type AutosaveTimerHandle = number | NodeJS.Timeout;
type SetAutosaveInterval = (handler: () => void, timeoutMs: number) => AutosaveTimerHandle;
type ClearAutosaveInterval = (handle: AutosaveTimerHandle) => void;

interface AutosaveSchedulerOptions {
  intervalMs?: number;
  getTick: () => number;
  save: () => Promise<void>;
  isExternalSaveInFlight?: () => boolean;
  setIntervalFn?: SetAutosaveInterval;
  clearIntervalFn?: ClearAutosaveInterval;
}

/**
 * Real-time autosave scheduling. The scheduler owns the overlap and
 * no-progress rules; the callback owns file construction, HTTP and HUD text.
 */
export class AutosaveScheduler {
  private readonly intervalMs: number;
  private readonly getTick: () => number;
  private readonly save: () => Promise<void>;
  private readonly isExternalSaveInFlight: () => boolean;
  private readonly setIntervalFn: SetAutosaveInterval;
  private readonly clearIntervalFn: ClearAutosaveInterval;
  private timer: AutosaveTimerHandle | null = null;
  private inFlight: Promise<AutosaveFireResult> | null = null;
  private lastSuccessfulTick: number | null = null;

  public constructor(options: AutosaveSchedulerOptions) {
    this.intervalMs = options.intervalMs ?? 300_000;
    this.getTick = options.getTick;
    this.save = options.save;
    this.isExternalSaveInFlight = options.isExternalSaveInFlight ?? (() => false);
    this.setIntervalFn =
      options.setIntervalFn ?? ((handler, timeout) => globalThis.setInterval(handler, timeout));
    this.clearIntervalFn =
      options.clearIntervalFn ??
      ((handle) => {
        globalThis.clearInterval(handle as number);
      });
  }

  public start(): void {
    if (this.timer !== null) return;
    this.timer = this.setIntervalFn(() => {
      void this.fire();
    }, this.intervalMs);
  }

  public stop(): void {
    if (this.timer !== null) {
      this.clearIntervalFn(this.timer);
      this.timer = null;
    }
  }

  public isBusy(): boolean {
    return this.inFlight !== null;
  }

  /** Wait for an autosave already in flight; never starts a new one. */
  public async waitForInFlight(): Promise<void> {
    if (this.inFlight !== null) await this.inFlight;
  }

  /** Manual saves count as successful saves for the no-progress skip rule. */
  public markSuccessfulSave(tick: number): void {
    this.lastSuccessfulTick = tick;
  }

  /**
   * Fire once. Concurrent callers share the same in-flight save rather than
   * overlapping writes; failures do not update the baseline or stop the timer.
   */
  public async fire(): Promise<AutosaveFireResult> {
    return this.fireInternal(false);
  }

  /** Fire even when the tick is unchanged; used when leaving would lose command-log progress. */
  public async forceFire(): Promise<AutosaveFireResult> {
    if (this.inFlight !== null) await this.inFlight;
    return this.fireInternal(true);
  }

  private async fireInternal(force: boolean): Promise<AutosaveFireResult> {
    if (this.inFlight !== null) return this.inFlight;
    const tick = this.getTick();
    if (!force && this.lastSuccessfulTick === tick) return 'unchanged';
    if (this.isExternalSaveInFlight()) return 'in-flight';
    const work = (async (): Promise<AutosaveFireResult> => {
      try {
        await this.save();
        this.lastSuccessfulTick = tick;
        return 'saved';
      } catch {
        return 'failed';
      } finally {
        this.inFlight = null;
      }
    })();
    this.inFlight = work;
    return work;
  }
}
