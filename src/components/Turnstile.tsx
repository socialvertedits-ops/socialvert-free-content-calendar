import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { RefreshCw, ShieldAlert } from 'lucide-react';
import { Button } from './ui';

/**
 * Cloudflare Turnstile widget.
 *
 * The widget produces a one-time token in the browser. The token is useless
 * on its own: the Apps Script endpoint sends it to Cloudflare together with
 * the SECRET key (which only the server knows) to confirm that a real
 * challenge was passed. This component only ever handles the public SITE key.
 */

interface TurnstileApi {
  render(container: HTMLElement, options: Record<string, unknown>): string;
  reset(widgetId?: string): void;
  remove(widgetId: string): void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SCRIPT_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
const SCRIPT_TIMEOUT_MS = 15_000;

let scriptPromise: Promise<TurnstileApi> | null = null;

function loadScript(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (scriptPromise) return scriptPromise;

  scriptPromise = new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    const fail = () => {
      script.remove();
      scriptPromise = null;
      reject(new Error('Turnstile failed to load'));
    };
    const timer = window.setTimeout(fail, SCRIPT_TIMEOUT_MS);
    script.onload = () => {
      window.clearTimeout(timer);
      if (window.turnstile) resolve(window.turnstile);
      else fail();
    };
    script.onerror = () => {
      window.clearTimeout(timer);
      fail();
    };
    document.head.appendChild(script);
  });
  return scriptPromise;
}

export interface TurnstileHandle {
  /** Discards the current token and asks for a new challenge. Tokens are single-use. */
  reset(): void;
}

interface Props {
  siteKey: string;
  /** Called with a fresh token, or null when the token expired or was reset. */
  onToken(token: string | null): void;
  ref?: Ref<TurnstileHandle>;
}

export function Turnstile({ siteKey, onToken, ref }: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetId = useRef<string | null>(null);
  const onTokenRef = useRef(onToken);
  onTokenRef.current = onToken;
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [attempt, setAttempt] = useState(0);

  useImperativeHandle(
    ref,
    () => ({
      reset() {
        onTokenRef.current(null);
        if (widgetId.current && window.turnstile) {
          try {
            window.turnstile.reset(widgetId.current);
          } catch {
            // The widget is gone; a re-render below will create a new one.
          }
        }
      },
    }),
    [],
  );

  useEffect(() => {
    let cancelled = false;
    setState('loading');

    loadScript()
      .then((api) => {
        if (cancelled || !containerRef.current) return;
        widgetId.current = api.render(containerRef.current, {
          sitekey: siteKey,
          action: 'onboarding',
          theme: 'light',
          size: 'flexible',
          callback: (token: string) => onTokenRef.current(token),
          'expired-callback': () => onTokenRef.current(null),
          'timeout-callback': () => onTokenRef.current(null),
          'error-callback': () => {
            onTokenRef.current(null);
            // Returning true tells Turnstile the error was handled here.
            return true;
          },
        });
        setState('ready');
      })
      .catch(() => {
        if (!cancelled) setState('failed');
      });

    return () => {
      cancelled = true;
      if (widgetId.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetId.current);
        } catch {
          // Already removed.
        }
      }
      widgetId.current = null;
    };
  }, [siteKey, attempt]);

  return (
    <div className="relative">
      <div
        ref={containerRef}
        className={state === 'failed' ? 'hidden' : 'min-h-[65px]'}
        data-testid="turnstile"
      />
      {state === 'loading' && (
        <p className="absolute inset-0 flex items-center text-[13px] text-ink-400">Loading spam check…</p>
      )}
      {state === 'failed' && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-[13px] text-amber-900">
          <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <div className="flex-1">
            <p className="font-semibold">The spam check couldn't load.</p>
            <p className="mt-0.5">
              Check your connection, or pause any content blocker for this page, then try again.
            </p>
            <Button size="sm" icon={RefreshCw} className="mt-2" onClick={() => setAttempt((n) => n + 1)}>
              Retry
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
