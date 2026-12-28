import { useEffect, useRef } from 'react';
import { saveCustomFont } from '../storage/bookStore';
import type { ReaderSettings, ReaderTheme } from '../types/book';

interface SettingsPanelProps {
  open: boolean;
  settings: ReaderSettings;
  onChange: (next: ReaderSettings) => void;
  onClose: () => void;
}

const BUNDLED_FONTS = [
  { label: 'Literata (Novel Serif)', value: "'Literata', Georgia, serif" },
  { label: 'Merriweather (Classic Serif)', value: "'Merriweather', Georgia, serif" },
  { label: 'Inter (Clean Sans)', value: "'Inter', system-ui, sans-serif" },
  { label: 'Atkinson Hyperlegible', value: "'Atkinson Hyperlegible', sans-serif" },
  { label: 'System Serif', value: 'Georgia, Cambria, serif' },
  { label: 'System Sans', value: 'system-ui, -apple-system, sans-serif' },
];

const THEMES: Array<{ id: ReaderTheme; label: string }> = [
  { id: 'light', label: 'Light' },
  { id: 'sepia', label: 'Sepia' },
  { id: 'dark', label: 'Dark' },
  { id: 'oled', label: 'OLED' },
];

function sanitizeFontName(rawName: string): string {
  const clean = rawName
    .replace(/\.(ttf|otf|woff2?)$/i, '')
    .replace(/[^a-zA-Z0-9 _-]/g, '')
    .trim();
  return clean || 'CustomFont';
}

export function SettingsPanel({
  open,
  settings,
  onChange,
  onClose,
}: SettingsPanelProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const handleBackdropClick = (e: React.MouseEvent<HTMLDialogElement>) => {
    if (e.target === dialogRef.current) onClose();
  };

  const handleCustomFontUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const fontName = sanitizeFontName(file.name);
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });

    await saveCustomFont(fontName, dataUrl);
    const face = new FontFace(fontName, `url(${dataUrl})`);
    await face.load();
    document.fonts.add(face);

    const existing = settings.customFonts.filter((name) => name !== fontName);
    onChange({
      ...settings,
      customFonts: [...existing, fontName],
      fontFamily: `'${fontName}', serif`,
    });
    e.target.value = '';
  };

  return (
    <dialog
      ref={dialogRef}
      className="reader-dialog"
      aria-label="Reader Typography Settings"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={handleBackdropClick}
    >
      <div className="dialog-header">
        <h3>Reading Settings</h3>
        <button type="button" onClick={onClose} aria-label="Close settings">
          ✕
        </button>
      </div>

      <div className="dialog-body">
        <div className="setting-group">
          <label htmlFor="font-select">Font Family</label>
          <select
            id="font-select"
            value={settings.fontFamily}
            onChange={(e) => onChange({ ...settings, fontFamily: e.target.value })}
          >
            {BUNDLED_FONTS.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
            {settings.customFonts.map((fontName) => (
              <option key={fontName} value={`'${fontName}', serif`}>
                {fontName} (Custom)
              </option>
            ))}
          </select>
        </div>

        <div className="setting-group">
          <label htmlFor="custom-font-upload">Upload Custom Font (.ttf, .otf, .woff2)</label>
          <input
            id="custom-font-upload"
            type="file"
            accept=".ttf,.otf,.woff,.woff2"
            onChange={handleCustomFontUpload}
          />
        </div>

        <div className="setting-group">
          <label htmlFor="font-size-range">
            <span>Font Size</span>
            <span>{settings.fontSize}px</span>
          </label>
          <input
            id="font-size-range"
            type="range"
            min={14}
            max={32}
            step={1}
            value={settings.fontSize}
            onChange={(e) =>
              onChange({ ...settings, fontSize: Number(e.target.value) })
            }
          />
        </div>

        <div className="setting-group">
          <label htmlFor="line-height-range">
            <span>Line Spacing</span>
            <span>{settings.lineHeight.toFixed(2)}</span>
          </label>
          <input
            id="line-height-range"
            type="range"
            min={1.35}
            max={2.3}
            step={0.05}
            value={settings.lineHeight}
            onChange={(e) =>
              onChange({ ...settings, lineHeight: Number(e.target.value) })
            }
          />
        </div>

        <div className="setting-group">
          <label htmlFor="width-range">
            <span>Column Width</span>
            <span>{settings.maxWidth}px</span>
          </label>
          <input
            id="width-range"
            type="range"
            min={500}
            max={960}
            step={20}
            value={settings.maxWidth}
            onChange={(e) =>
              onChange({ ...settings, maxWidth: Number(e.target.value) })
            }
          />
        </div>

        <div className="setting-group">
          <label>Text Alignment</label>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button
              type="button"
              className={settings.textAlign === 'left' ? 'primary' : ''}
              style={{ flex: 1 }}
              onClick={() => onChange({ ...settings, textAlign: 'left' })}
            >
              Left
            </button>
            <button
              type="button"
              className={settings.textAlign === 'justify' ? 'primary' : ''}
              style={{ flex: 1 }}
              onClick={() => onChange({ ...settings, textAlign: 'justify' })}
            >
              Justify
            </button>
          </div>
        </div>

        <div className="setting-group">
          <label>Color Theme</label>
          <div className="theme-grid">
            {THEMES.map((t) => (
              <button
                key={t.id}
                type="button"
                className={`theme-chip ${settings.theme === t.id ? 'active' : ''}`}
                onClick={() => onChange({ ...settings, theme: t.id })}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </dialog>
  );
}
