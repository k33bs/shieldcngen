import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import {
  badgeHtml,
  badgeMarkdown,
  badgeUrl,
  DEFAULT_GLOBAL,
  type Badge,
  type BadgeGroup,
  type GlobalSettings,
  type Mode,
  type Overrides,
  type Size,
  type Theme,
  type Variant,
} from '@/lib/shieldcn';
import { deserialize, mergeRefresh, serialize, type Config } from '@/lib/config';
import { inspect, type InspectResult } from '@/lib/detect';

const VARIANTS: Variant[] = [
  'default',
  'secondary',
  'outline',
  'ghost',
  'destructive',
  'branded',
];
const SIZES: Size[] = ['xs', 'sm', 'default', 'lg'];
const MODES: Mode[] = ['dark', 'light'];
const THEMES: Theme[] = [
  'none',
  'zinc',
  'slate',
  'stone',
  'neutral',
  'gray',
  'blue',
  'green',
  'rose',
  'orange',
  'amber',
  'violet',
  'purple',
  'red',
  'cyan',
  'emerald',
];

const GROUP_TITLES: Record<BadgeGroup, string> = {
  github: 'GitHub',
  package: 'Package',
  tooling: 'Tooling',
  stack: 'Stack',
  modern: 'Modern',
  community: 'Community',
};

const GROUP_ORDER: BadgeGroup[] = [
  'github',
  'package',
  'tooling',
  'stack',
  'modern',
  'community',
];

type Tab = 'url' | 'config';

export default function App() {
  const [tab, setTab] = useState<Tab>('url');
  const [inputUrl, setInputUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [config, setConfig] = useState<Config | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [shieldsIoUrls, setShieldsIoUrls] = useState<string[]>([]);
  const [refreshDiff, setRefreshDiff] = useState<
    { added: string[]; refreshed: string[]; missing: string[] } | null
  >(null);
  const [activePopover, setActivePopover] = useState<string | null>(null);

  const updateGlobal = useCallback((patch: Partial<GlobalSettings>) => {
    setConfig((c) => (c ? { ...c, global: { ...c.global, ...patch } } : c));
  }, []);

  const updateBadge = useCallback((id: string, patch: Partial<Badge>) => {
    setConfig((c) => {
      if (!c) return c;
      return {
        ...c,
        badges: c.badges.map((b) => (b.id === id ? { ...b, ...patch } : b)),
      };
    });
  }, []);

  const updateOverrides = useCallback((id: string, patch: Overrides) => {
    setConfig((c) => {
      if (!c) return c;
      return {
        ...c,
        badges: c.badges.map((b) =>
          b.id === id ? { ...b, overrides: { ...b.overrides, ...patch } } : b,
        ),
      };
    });
  }, []);

  const removeBadge = useCallback((id: string) => {
    setConfig((c) => {
      if (!c) return c;
      return {
        ...c,
        badges: c.badges.map((b) => (b.id === id ? { ...b, enabled: false } : b)),
      };
    });
    setActivePopover(null);
  }, []);

  const inspectAbortRef = useRef<AbortController | null>(null);

  const runInspect = useCallback(async (url: string): Promise<InspectResult | null> => {
    // Cancel any in-flight inspect — only the latest one wins.
    inspectAbortRef.current?.abort();
    const controller = new AbortController();
    inspectAbortRef.current = controller;

    setLoading(true);
    setError(null);
    setRefreshDiff(null);
    try {
      const result = await inspect(url, controller.signal);
      // If a newer call superseded this one, drop the result silently.
      if (controller.signal.aborted) return null;
      if ('error' in result) {
        setError(result.error);
        return null;
      }
      return result;
    } catch (e) {
      if (controller.signal.aborted) return null;
      setError((e as Error).message);
      return null;
    } finally {
      // Only clear loading if THIS call is still the current one.
      if (inspectAbortRef.current === controller) {
        setLoading(false);
        inspectAbortRef.current = null;
      }
    }
  }, []);

  useEffect(() => {
    return () => {
      inspectAbortRef.current?.abort();
    };
  }, []);

  const handleGenerate = useCallback(async () => {
    if (!inputUrl.trim()) return;
    const result = await runInspect(inputUrl.trim());
    if (!result) return;
    setConfig({
      version: 1,
      source: { type: 'github', ...result.source },
      global: DEFAULT_GLOBAL,
      badges: result.badges,
      generatedAt: new Date().toISOString(),
    });
    setNotes(result.notes);
    setShieldsIoUrls(result.existingShieldsIoUrls);
  }, [inputUrl, runInspect]);

  const handleConfigUpload = useCallback(async (file: File) => {
    setError(null);
    try {
      const text = await file.text();
      const parsed = deserialize(text);
      if (!parsed.ok) {
        setError(parsed.error);
        return;
      }
      setConfig(parsed.config);
      setInputUrl(parsed.config.source.url);
      setNotes([]);
      setShieldsIoUrls([]);
      setRefreshDiff(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  // Use ref so refresh always reads the LATEST config, not the one captured
  // when the button was clicked. Prevents losing edits made while inspect is in flight.
  const configRef = useRef<Config | null>(null);
  useEffect(() => {
    configRef.current = config;
  }, [config]);

  const handleRefresh = useCallback(async () => {
    const sourceUrl = configRef.current?.source.url;
    if (!sourceUrl) return;
    const result = await runInspect(sourceUrl);
    if (!result) return;
    const latest = configRef.current;
    if (!latest) return;
    const merged = mergeRefresh(latest, {
      badges: result.badges,
      source: { type: 'github', ...result.source },
    });
    setConfig(merged.config);
    setNotes(result.notes);
    setShieldsIoUrls(result.existingShieldsIoUrls);
    setRefreshDiff(merged.diff);
  }, [runInspect]);

  const markdown = useMemo(() => {
    if (!config) return '';
    return config.badges
      .filter((b) => b.enabled)
      .map((b) => badgeMarkdown(b, config.global))
      .join('\n');
  }, [config]);

  const enabledBadges = useMemo(
    () => (config ? config.badges.filter((b) => b.enabled) : []),
    [config],
  );

  const copy = useCallback(async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      /* ignore */
    }
  }, []);

  const downloadText = useCallback(
    (text: string, filename: string, type: string) => {
      const blob = new Blob([text], { type });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    },
    [],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActivePopover(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <>
      <div className="tabs" role="tablist">
        <button
          role="tab"
          aria-pressed={tab === 'url'}
          onClick={() => setTab('url')}
          type="button"
        >
          From GitHub URL
        </button>
        <button
          role="tab"
          aria-pressed={tab === 'config'}
          onClick={() => setTab('config')}
          type="button"
        >
          From config file
        </button>
      </div>

      {tab === 'url' ? (
        <div className="card">
          <label htmlFor="url-input" className="muted" style={{ fontSize: 12, display: 'block', marginBottom: 6 }}>
            GitHub repository URL or owner/repo
          </label>
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              id="url-input"
              type="text"
              placeholder="vercel/next.js or https://github.com/vercel/next.js"
              value={inputUrl}
              onChange={(e) => setInputUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleGenerate();
              }}
            />
            <button
              className="btn"
              onClick={() => void handleGenerate()}
              disabled={loading || !inputUrl.trim()}
              type="button"
            >
              {loading ? 'Generating…' : 'Generate'}
            </button>
          </div>
        </div>
      ) : (
        <ConfigDropZone onFile={handleConfigUpload} />
      )}

      {error && <div className="error" style={{ marginTop: 16 }}>{error}</div>}

      {config && (
        <ResultsPanel
          config={config}
          notes={notes}
          shieldsIoUrls={shieldsIoUrls}
          refreshDiff={refreshDiff}
          markdown={markdown}
          enabledBadges={enabledBadges}
          activePopover={activePopover}
          setActivePopover={setActivePopover}
          updateGlobal={updateGlobal}
          updateBadge={updateBadge}
          updateOverrides={updateOverrides}
          removeBadge={removeBadge}
          onRefresh={() => void handleRefresh()}
          onCopy={copy}
          onDownload={downloadText}
          loading={loading}
        />
      )}
    </>
  );
}

function ConfigDropZone({ onFile }: { onFile: (f: File) => void }) {
  const [dragOver, setDragOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <div
      className="card"
      style={{
        border: dragOver ? '1px dashed var(--accent)' : '1px dashed var(--border-strong)',
        textAlign: 'center',
        padding: 32,
      }}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        const file = e.dataTransfer.files?.[0];
        if (file) onFile(file);
      }}
    >
      <p style={{ margin: '0 0 10px', fontSize: 14 }}>
        Drop a <span className="kbd">.shieldcngen.json</span> file here, or
      </p>
      <button
        className="btn secondary"
        type="button"
        onClick={() => inputRef.current?.click()}
      >
        Choose a file
      </button>
      <input
        ref={inputRef}
        type="file"
        accept=".json,application/json"
        style={{ display: 'none' }}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onFile(file);
          e.target.value = '';
        }}
      />
    </div>
  );
}

type ResultsPanelProps = {
  config: Config;
  notes: string[];
  shieldsIoUrls: string[];
  refreshDiff: { added: string[]; refreshed: string[]; missing: string[] } | null;
  markdown: string;
  enabledBadges: Badge[];
  activePopover: string | null;
  setActivePopover: (id: string | null) => void;
  updateGlobal: (patch: Partial<GlobalSettings>) => void;
  updateBadge: (id: string, patch: Partial<Badge>) => void;
  updateOverrides: (id: string, patch: Overrides) => void;
  removeBadge: (id: string) => void;
  onRefresh: () => void;
  onCopy: (text: string) => void;
  onDownload: (text: string, filename: string, type: string) => void;
  loading: boolean;
};

function ResultsPanel({
  config,
  notes,
  shieldsIoUrls,
  refreshDiff,
  markdown,
  enabledBadges,
  activePopover,
  setActivePopover,
  updateGlobal,
  updateBadge,
  updateOverrides,
  removeBadge,
  onRefresh,
  onCopy,
  onDownload,
  loading,
}: ResultsPanelProps) {
  const byGroup = useMemo(() => {
    const map = new Map<BadgeGroup, Badge[]>();
    for (const b of config.badges) {
      const arr = map.get(b.group) ?? [];
      arr.push(b);
      map.set(b.group, arr);
    }
    return map;
  }, [config.badges]);

  const downloadConfig = useCallback(() => {
    const safeName = `${config.source.owner}-${config.source.repo}.shieldcngen.json`;
    onDownload(serialize(config), safeName, 'application/json');
  }, [config, onDownload]);

  const downloadMarkdown = useCallback(() => {
    onDownload(markdown + '\n', 'badges.md', 'text/markdown');
  }, [markdown, onDownload]);

  return (
    <div className="section">
      <div className="status-line">
        Detected <strong>{enabledBadges.length}</strong> badge
        {enabledBadges.length === 1 ? '' : 's'} for{' '}
        <code>
          {config.source.owner}/{config.source.repo}
        </code>
        {refreshDiff && (
          <>
            {' '}
            · <span style={{ color: '#86efac' }}>+{refreshDiff.added.length} new</span>
            {refreshDiff.missing.length > 0 && (
              <>
                {' '}
                ·{' '}
                <span style={{ color: '#fca5a5' }}>
                  {refreshDiff.missing.length} no longer detected
                </span>
              </>
            )}
          </>
        )}
      </div>

      {notes.length > 0 && (
        <div className="notes">
          {notes.map((n) => (
            <div key={n}>· {n}</div>
          ))}
        </div>
      )}

      <h3 className="section-title" style={{ marginTop: 24 }}>
        Global defaults
      </h3>
      <div className="global-bar">
        <Select
          label="Variant"
          value={config.global.variant}
          options={VARIANTS}
          onChange={(v) => updateGlobal({ variant: v as Variant })}
        />
        <Select
          label="Size"
          value={config.global.size}
          options={SIZES}
          onChange={(v) => updateGlobal({ size: v as Size })}
        />
        <Select
          label="Theme"
          value={config.global.theme}
          options={THEMES}
          onChange={(v) => updateGlobal({ theme: v as Theme })}
        />
        <Select
          label="Mode"
          value={config.global.mode}
          options={MODES}
          onChange={(v) => updateGlobal({ mode: v as Mode })}
        />
      </div>

      {GROUP_ORDER.map((group) => {
        const items = byGroup.get(group);
        if (!items || items.length === 0) return null;
        const visible = items.filter((b) => b.enabled);
        if (visible.length === 0) return null;
        return (
          <section key={group} className="section">
            <div className="group-heading">
              <h3>{GROUP_TITLES[group]}</h3>
              <span className="count">{visible.length}</span>
            </div>
            <div className="badge-grid">
              {visible.map((badge) => (
                <BadgeItem
                  key={badge.id}
                  badge={badge}
                  global={config.global}
                  active={activePopover === badge.id}
                  onActivate={() =>
                    setActivePopover(activePopover === badge.id ? null : badge.id)
                  }
                  onClose={() => setActivePopover(null)}
                  onUpdate={(patch) => updateBadge(badge.id, patch)}
                  onUpdateOverrides={(patch) => updateOverrides(badge.id, patch)}
                  onRemove={() => removeBadge(badge.id)}
                  onCopy={onCopy}
                />
              ))}
            </div>
          </section>
        );
      })}

      <h3 className="section-title" style={{ marginTop: 32 }}>
        Markdown output
      </h3>
      <textarea readOnly value={markdown} rows={Math.min(Math.max(enabledBadges.length, 4), 16)} />

      <div className="action-row">
        <button className="btn" type="button" onClick={() => onCopy(markdown)}>
          Copy markdown
        </button>
        <button className="btn secondary" type="button" onClick={downloadMarkdown}>
          Download .md
        </button>
        <button className="btn secondary" type="button" onClick={downloadConfig}>
          Download config
        </button>
        <button
          className="btn secondary"
          type="button"
          onClick={onRefresh}
          disabled={loading}
        >
          {loading ? 'Refreshing…' : 'Refresh from GitHub'}
        </button>
      </div>

      {shieldsIoUrls.length > 0 && (
        <details style={{ marginTop: 24, color: 'var(--text-muted)', fontSize: 13 }}>
          <summary style={{ cursor: 'pointer' }}>
            {shieldsIoUrls.length} existing shields.io badge
            {shieldsIoUrls.length === 1 ? '' : 's'} found in README (migration coming soon)
          </summary>
          <ul style={{ marginTop: 8 }}>
            {shieldsIoUrls.map((u) => (
              <li key={u}>
                <code style={{ fontSize: 11 }}>{u}</code>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function Select({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly string[];
  onChange: (v: string) => void;
}) {
  return (
    <label>
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((opt) => (
          <option key={opt} value={opt}>
            {opt}
          </option>
        ))}
      </select>
    </label>
  );
}

type BadgeItemProps = {
  badge: Badge;
  global: GlobalSettings;
  active: boolean;
  onActivate: () => void;
  onClose: () => void;
  onUpdate: (patch: Partial<Badge>) => void;
  onUpdateOverrides: (patch: Overrides) => void;
  onRemove: () => void;
  onCopy: (text: string) => void;
};

function BadgeItem({
  badge,
  global,
  active,
  onActivate,
  onClose,
  onUpdate,
  onUpdateOverrides,
  onRemove,
  onCopy,
}: BadgeItemProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const url = badgeUrl(badge, global);
  const md = badgeMarkdown(badge, global);
  const html = badgeHtml(badge, global);

  useEffect(() => {
    if (!active) return;
    const onClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (containerRef.current && !containerRef.current.contains(target)) {
        onClose();
      }
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [active, onClose]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onActivate();
    }
  };

  return (
    <div
      ref={containerRef}
      role="button"
      tabIndex={0}
      className={`badge-item ${badge.enabled ? '' : 'disabled'}`}
      aria-expanded={active}
      onClick={(e) => {
        // Don't toggle if click originated inside the popover
        if (popoverRef.current && popoverRef.current.contains(e.target as Node)) return;
        onActivate();
      }}
      onKeyDown={onKeyDown}
    >
      <img src={url} alt={badge.label} loading="lazy" />
      {active && (
        <Popover
          ref={popoverRef}
          badge={badge}
          global={global}
          url={url}
          md={md}
          html={html}
          onUpdate={onUpdate}
          onUpdateOverrides={onUpdateOverrides}
          onRemove={onRemove}
          onClose={onClose}
          onCopy={onCopy}
        />
      )}
    </div>
  );
}

type PopoverProps = {
  badge: Badge;
  global: GlobalSettings;
  url: string;
  md: string;
  html: string;
  onUpdate: (patch: Partial<Badge>) => void;
  onUpdateOverrides: (patch: Overrides) => void;
  onRemove: () => void;
  onClose: () => void;
  onCopy: (text: string) => void;
};

function Popover({
  badge,
  url,
  md,
  html,
  onUpdate,
  onUpdateOverrides,
  onRemove,
  onClose,
  onCopy,
  ref,
}: PopoverProps & { ref: React.Ref<HTMLDivElement> }) {
    const innerRef = useRef<HTMLDivElement>(null);
    const [style, setStyle] = useState<CSSProperties>({ visibility: 'hidden' });

    useLayoutEffect(() => {
      const el = innerRef.current;
      if (!el) return;
      const parent = el.parentElement;
      if (!parent) return;

      const recompute = () => {
        const p = innerRef.current;
        const pa = p?.parentElement;
        if (!p || !pa) return;
        const parentRect = pa.getBoundingClientRect();
        const popRect = p.getBoundingClientRect();
        const margin = 8;
        const safe = 16; // viewport edge safety

        // Vertical: prefer below; flip if not enough room
        const spaceBelow = window.innerHeight - parentRect.bottom;
        const placeAbove = spaceBelow < popRect.height + safe;
        const top = placeAbove ? -(popRect.height + margin) : parentRect.height + margin;

        // Horizontal: clamp to viewport on both sides
        // Default: align popover left with parent left (left = 0 in parent coords)
        let left = 0;
        const popLeftViewport = parentRect.left;
        const popRightViewport = popLeftViewport + popRect.width;

        if (popRightViewport > window.innerWidth - safe) {
          // Push left
          left = window.innerWidth - safe - popRightViewport;
        }
        if (parentRect.left + left < safe) {
          // Push right
          left = safe - parentRect.left;
        }
        // If popover is wider than viewport - 2*safe, just align to safe margin
        if (popRect.width > window.innerWidth - safe * 2) {
          left = safe - parentRect.left;
        }

        setStyle({ top, left });
      };

      recompute();

      const ro = new ResizeObserver(recompute);
      ro.observe(el);

      window.addEventListener('resize', recompute);
      window.addEventListener('scroll', recompute, { passive: true, capture: true });

      return () => {
        ro.disconnect();
        window.removeEventListener('resize', recompute);
        window.removeEventListener('scroll', recompute, { capture: true } as EventListenerOptions);
      };
    }, []);

    const forwarded = (el: HTMLDivElement | null) => {
      innerRef.current = el;
      if (typeof ref === 'function') ref(el);
      else if (ref && 'current' in ref) {
        (ref as { current: HTMLDivElement | null }).current = el;
      }
    };

    const setOverride = (key: keyof Overrides, value: string | number | boolean | undefined) => {
      if (value === '' || value === undefined) {
        const next = { ...badge.overrides };
        delete next[key];
        onUpdate({ overrides: next });
      } else {
        onUpdateOverrides({ [key]: value } as Overrides);
      }
    };

    return (
      <div
        ref={forwarded}
        className="popover"
        role="dialog"
        style={style}
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 8,
          }}
        >
          <strong style={{ fontSize: 13 }}>{badge.label}</strong>
          <button
            type="button"
            className="btn small secondary"
            onClick={onClose}
            aria-label="Close"
          >
            ✕
          </button>
        </div>

        <div className="popover-row">
          <div className="popover-field">
            <label>Variant</label>
            <select
              value={badge.overrides.variant ?? ''}
              onChange={(e) => setOverride('variant', e.target.value)}
            >
              <option value="">(global)</option>
              {VARIANTS.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </div>
          <div className="popover-field">
            <label>Size</label>
            <select
              value={badge.overrides.size ?? ''}
              onChange={(e) => setOverride('size', e.target.value)}
            >
              <option value="">(global)</option>
              {SIZES.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </div>
          <div className="popover-field">
            <label>Theme</label>
            <select
              value={badge.overrides.theme ?? ''}
              onChange={(e) => setOverride('theme', e.target.value)}
            >
              <option value="">(global)</option>
              {THEMES.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </div>
          <div className="popover-field">
            <label>Mode</label>
            <select
              value={badge.overrides.mode ?? ''}
              onChange={(e) => setOverride('mode', e.target.value)}
            >
              <option value="">(global)</option>
              {MODES.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="popover-row">
          <ColorField
            label="Value color"
            value={badge.overrides.color ?? ''}
            onChange={(v) => setOverride('color', v)}
          />
          <ColorField
            label="Label color"
            value={badge.overrides.labelColor ?? ''}
            onChange={(v) => setOverride('labelColor', v)}
          />
        </div>

        <details style={{ marginTop: 8 }}>
          <summary style={{ cursor: 'pointer', fontSize: 11, color: 'var(--text-muted)' }}>
            Advanced
          </summary>
          <div style={{ marginTop: 8 }}>
            <div className="popover-row">
              <ColorField
                label="Value text"
                value={badge.overrides.valueColor ?? ''}
                onChange={(v) => setOverride('valueColor', v)}
              />
              <ColorField
                label="Label text"
                value={badge.overrides.labelTextColor ?? ''}
                onChange={(v) => setOverride('labelTextColor', v)}
              />
            </div>
            <div className="popover-field">
              <label>Custom label</label>
              <input
                type="text"
                placeholder="(default)"
                value={badge.overrides.label ?? ''}
                onChange={(e) => setOverride('label', e.target.value)}
              />
            </div>
            <div className="popover-row">
              <div className="popover-field">
                <label>Logo</label>
                <input
                  type="text"
                  placeholder="slug or lucide:name"
                  value={
                    typeof badge.overrides.logo === 'string'
                      ? badge.overrides.logo
                      : badge.overrides.logo === false
                        ? 'false'
                        : ''
                  }
                  onChange={(e) => {
                    const raw = e.target.value.trim();
                    if (raw === 'false') setOverride('logo', false);
                    else setOverride('logo', raw);
                  }}
                />
              </div>
              <ColorField
                label="Logo color"
                value={badge.overrides.logoColor ?? ''}
                onChange={(v) => setOverride('logoColor', v)}
              />
            </div>
          </div>
        </details>

        <hr className="popover-section-divider" />

        <label
          style={{
            fontSize: 11,
            textTransform: 'uppercase',
            letterSpacing: '0.06em',
            color: 'var(--text-muted)',
            display: 'block',
            marginBottom: 6,
          }}
        >
          Embed
        </label>
        <EmbedField label="Markdown" value={md} onCopy={onCopy} />
        <EmbedField label="HTML" value={html} onCopy={onCopy} />
        <EmbedField label="URL" value={url} onCopy={onCopy} />

        <hr className="popover-section-divider" />

        <button
          type="button"
          className="btn danger small"
          style={{ width: '100%' }}
          onClick={onRemove}
        >
          Remove this badge
        </button>
      </div>
    );
}

function EmbedField({
  label,
  value,
  onCopy,
}: {
  label: string;
  value: string;
  onCopy: (text: string) => void;
}) {
  return (
    <div className="embed-field" title={label}>
      <textarea readOnly value={value} rows={1} aria-label={label} />
      <button type="button" className="btn secondary" onClick={() => onCopy(value)}>
        Copy
      </button>
    </div>
  );
}

function ColorField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const withHash = value ? (value.startsWith('#') ? value : `#${value}`) : '#000000';
  return (
    <div className="popover-field">
      <label>{label}</label>
      <div className="color-input">
        <input
          type="color"
          value={withHash}
          onChange={(e) => onChange(e.target.value.replace(/^#/, ''))}
        />
        <input
          type="text"
          placeholder="(none)"
          value={value}
          onChange={(e) => onChange(e.target.value.replace(/^#/, ''))}
        />
      </div>
    </div>
  );
}
