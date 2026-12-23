/** The crash screen (section 19, D-142) and the guard that catches a screen that cannot be drawn. */
import { Component, type ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { crash, type Crash } from './crash';
import { fill } from './menu';
import { t } from './session';

export class CrashGuard extends Component<{ children: ComponentChildren }> {
  override state = { failed: false };

  static override getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override componentDidCatch(error: unknown): void {
    // After this render: the crash screen replaces the whole tree.
    queueMicrotask(() => crash(error, 'screen'));
  }

  override render(): ComponentChildren {
    return this.state.failed ? null : this.props.children;
  }
}

export function CrashScreen({
  crash: c,
  onLoadLast,
  onMenu,
}: {
  crash: Crash;
  /** Null when this run has no save that can be loaded. */
  onLoadLast: (() => void) | null;
  onMenu: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const { file } = c;
  return (
    <div class="menu-screen crash" role="main">
      <div class="menu-sky" aria-hidden="true" />
      <div class="menu-col">
        <h1>{t('ui.crash.title')}</h1>
        <p role="alert">{t('ui.crash.what')}</p>
        <nav class="menu-list" aria-label={t('ui.crash.title')}>
          {onLoadLast && (
            <button class="menu-item primary" onClick={onLoadLast} autoFocus>
              <span class="mi-main">{t('ui.crash.loadLast')}</span>
            </button>
          )}
          <button
            class={`menu-item${onLoadLast ? '' : ' primary'}`}
            onClick={onMenu}
            autoFocus={!onLoadLast}
          >
            <span class="mi-main">{t('ui.crash.menu')}</span>
          </button>
          {file && (
            <button
              class="menu-item"
              onClick={() =>
                void navigator.clipboard.writeText(file).then(
                  () => setCopied(true),
                  () => setCopied(false),
                )
              }
            >
              <span class="mi-main">{copied ? t('ui.crash.copied') : t('ui.crash.copy')}</span>
            </button>
          )}
        </nav>
        {file && <p class="note">{fill(t('ui.crash.report'), { file })}</p>}
        {import.meta.env.DEV && (
          <>
            <pre class="crash-stack">{c.report.error.stack}</pre>
            <a
              download="crash.json"
              href={URL.createObjectURL(new Blob([c.text], { type: 'application/json' }))}
            >
              crash.json
            </a>
          </>
        )}
      </div>
    </div>
  );
}
