import React, { useEffect, useState } from 'react';
import { X, KeyRound, CheckCircle2, ShieldCheck } from 'lucide-react';

const PRESET_MODELS = [
  { id: 'openai/gpt-4o-mini', label: 'GPT-4o Mini (fast & cheap)' },
  { id: 'google/gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash-Lite' },
  { id: 'anthropic/claude-3.5-haiku', label: 'Claude 3.5 Haiku' },
  { id: 'meta-llama/llama-3.3-70b-instruct', label: 'Llama 3.3 70B Instruct' },
];

export default function SettingsModal({
  open,
  onClose,
  apiKey,
  model,
  onSaveSettings,
  hasServerKey,
}) {
  const [draftKey, setDraftKey] = useState(apiKey || '');
  const [draftModel, setDraftModel] = useState(model || 'openai/gpt-4o-mini');

  useEffect(() => {
    if (!open) return;
    setDraftKey(apiKey || '');
    setDraftModel(model || 'openai/gpt-4o-mini');
  }, [open, apiKey, model]);

  if (!open) return null;

  function handleSubmit(e) {
    e.preventDefault();
    onSaveSettings({
      apiKey: draftKey.trim(),
      model: draftModel.trim() || 'openai/gpt-4o-mini',
    });
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-white/[0.1] bg-[#0F131C] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/[0.08]">
          <div className="flex items-center gap-2.5">
            <KeyRound className="w-4 h-4 text-emerald-400" />
            <h2 className="text-sm font-semibold text-zinc-100">OpenRouter AI Settings</h2>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="rounded-xl bg-white/[0.03] border border-white/[0.07] p-3.5 text-xs text-zinc-300 space-y-1.5">
            <div className="flex items-center gap-2 font-medium text-zinc-100">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              2-Stage Privacy-First Architecture
            </div>
            <p className="text-zinc-400 leading-relaxed">
              PDF decryption, text/Vision OCR, and 3-month recurrence detection run <strong>100% locally</strong>. OpenRouter only receives the ~5–15 detected recurring merchant names (~200 tokens) to clean up names, assign categories, and filter false positives.
            </p>
          </div>

          {hasServerKey && (
            <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-300">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              Server already has <code className="font-mono-num">OPENROUTER_API_KEY</code> set via environment.
            </div>
          )}

          <div>
            <label className="block text-xs text-zinc-400 mb-1.5">
              OpenRouter API Key {hasServerKey ? '(optional override)' : ''}
            </label>
            <input
              type="password"
              value={draftKey}
              onChange={(e) => setDraftKey(e.target.value)}
              placeholder="sk-or-v1-..."
              className="w-full px-3.5 py-2.5 text-sm font-mono-num rounded-xl bg-[#090B10] border border-white/[0.1] text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-emerald-400"
            />
            <p className="text-[11px] text-zinc-500 mt-1.5">
              Stored locally in your browser. Without a key, CediPulse still runs offline using its built-in Ghana &amp; global merchant dictionary.
            </p>
          </div>

          <div>
            <label className="block text-xs text-zinc-400 mb-1.5">OpenRouter Model</label>
            <div className="flex flex-wrap gap-1.5 mb-2">
              {PRESET_MODELS.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setDraftModel(m.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] border transition-colors cursor-pointer ${
                    draftModel === m.id
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      : 'bg-white/[0.03] border-white/[0.08] text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={draftModel}
              onChange={(e) => setDraftModel(e.target.value)}
              placeholder="openai/gpt-4o-mini"
              className="w-full px-3.5 py-2 text-xs font-mono-num rounded-xl bg-[#090B10] border border-white/[0.1] text-zinc-200 placeholder-zinc-600 focus:outline-none focus:border-emerald-400"
            />
          </div>

          <div className="flex items-center justify-between pt-2">
            {apiKey ? (
              <button
                type="button"
                onClick={() => {
                  setDraftKey('');
                  onSaveSettings({ apiKey: '', model: draftModel.trim() || 'openai/gpt-4o-mini' });
                  onClose();
                }}
                className="text-xs text-rose-400 hover:text-rose-300 cursor-pointer"
              >
                Clear saved key
              </button>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 rounded-xl text-xs font-medium text-zinc-300 hover:bg-white/[0.06] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-400 hover:bg-emerald-300 text-zinc-950 cursor-pointer"
              >
                Save Settings
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
