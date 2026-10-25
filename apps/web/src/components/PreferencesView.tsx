import React, { useState } from 'react';
import { Sliders, ShieldAlert, Cpu, HardDrive, Save, Globe } from 'lucide-react';
import type { WorkMode, Seniority } from '@next-opportunity/shared-types';

export const PreferencesView: React.FC = () => {
  const [targetTitles, setTargetTitles] = useState(['Staff Backend Architect', 'Staff Software Engineer', 'Lead Backend Engineer']);
  const [newTitle, setNewTitle] = useState('');
  const [workModes, setWorkModes] = useState<WorkMode[]>(['remote', 'hybrid']);
  const [seniority, setSeniority] = useState<Seniority[]>(['lead', 'senior']);
  const [excludedCompanies, setExcludedCompanies] = useState(['CryptoGambling Corp', 'Legacy Outsourcing Ltd']);
  const [newCompany, setNewCompany] = useState('');
  const [excludedKeywords, setExcludedKeywords] = useState(['PHP', 'WordPress', 'ActiveDirectory', 'On-call 24/7']);
  const [newKeyword, setNewKeyword] = useState('');

  const [activeLlm, setActiveLlm] = useState('gemini');
  const [savedSuccess, setSavedSuccess] = useState(false);

  const toggleWorkMode = (mode: WorkMode) => {
    if (workModes.includes(mode)) {
      setWorkModes(workModes.filter(m => m !== mode));
    } else {
      setWorkModes([...workModes, mode]);
    }
  };

  const toggleSeniority = (s: Seniority) => {
    if (seniority.includes(s)) {
      setSeniority(seniority.filter(item => item !== s));
    } else {
      setSeniority([...seniority, s]);
    }
  };

  const handleAddTitle = () => {
    if (!newTitle.trim()) return;
    setTargetTitles([...targetTitles, newTitle.trim()]);
    setNewTitle('');
  };

  const handleAddCompany = () => {
    if (!newCompany.trim()) return;
    setExcludedCompanies([...excludedCompanies, newCompany.trim()]);
    setNewCompany('');
  };

  const handleAddKeyword = () => {
    if (!newKeyword.trim()) return;
    setExcludedKeywords([...excludedKeywords, newKeyword.trim()]);
    setNewKeyword('');
  };

  const handleSave = () => {
    setSavedSuccess(true);
    setTimeout(() => setSavedSuccess(false), 3000);
  };

  return (
    <div style={{ maxWidth: 1400, margin: '28px auto', padding: '0 24px', display: 'flex', flexDirection: 'column', gap: 28 }}>
      {/* Top Banner */}
      <div className="glass-panel" style={{ padding: '28px 32px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className="badge badge-brand">Stage 1 & Stage 2 Weights</span>
            <span className="badge badge-cyan">Privacy Hardened</span>
          </div>
          <h1 style={{ fontSize: '1.9rem', marginTop: 10 }}>Search Preferences & Integrations</h1>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.92rem', marginTop: 4 }}>
            Fine-tune Stage 1 hard filters, Stage 2 coarse threshold matching, and manage local connectors & storage integrations.
          </p>
        </div>

        <button onClick={handleSave} className="btn btn-primary" style={{ padding: '12px 24px' }}>
          <Save size={18} />
          {savedSuccess ? 'Preferences Saved!' : 'Save Preferences'}
        </button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 28 }}>
        {/* Left Column: Filter Criteria */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
          {/* Target Titles & Work Modes */}
          <div className="glass-panel" style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 18 }}>
            <h3 style={{ fontSize: '1.1rem', display: 'flex', alignItems: 'center', gap: 8 }}>
              <Sliders size={18} color="var(--accent-primary)" />
              Target Titles & Work Modes
            </h3>

            {/* Target Titles Input */}
            <div>
              <label style={{ fontSize: '0.78rem', color: 'var(--text-dim)', fontWeight: 600 }}>Target Job Titles</label>
              <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                <input
                  type="text"
                  value={newTitle}
                  onChange={e => setNewTitle(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && handleAddTitle()}
                  placeholder="Add target title..."
                  className="input-field"
                  style={{ fontSize: '0.84rem' }}
                />
                <button onClick={handleAddTitle} className="btn btn-secondary btn-sm">Add</button>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
                {targetTitles.map((t, i) => (
                  <span key={i} className="badge badge-brand" style={{ fontSize: '0.8rem' }}>
                    {t}
                    <button
                      onClick={() => setTargetTitles(targetTitles.filter((_, idx) => idx !== i))}
                      style={{ background: 'transparent', border: 'none', color: '#a5b4fc', cursor: 'pointer', marginLeft: 4 }}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            </div>

            {/* Work Modes Toggle */}
            <div>
              <label style={{ fontSize: '0.78rem', color: 'var(--text-dim)', fontWeight: 600 }}>Permitted Work Modes</label>
              <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                {(['remote', 'hybrid', 'onsite'] as WorkMode[]).map((mode) => {
                  const isSelected = workModes.includes(mode);
                  return (
                    <button
                      key={mode}
                      onClick={() => toggleWorkMode(mode)}
                      className={`btn btn-sm ${isSelected ? 'btn-primary' : 'btn-secondary'}`}
                      style={{ textTransform: 'capitalize' }}
                    >
                      {mode}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Seniority Toggle */}
            <div>
              <label style={{ fontSize: '0.78rem', color: 'var(--text-dim)', fontWeight: 600 }}>Target Seniority Levels</label>
              <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                {(['entry', 'mid', 'senior', 'lead'] as Seniority[]).map((sen) => {
                  const isSelected = seniority.includes(sen);
                  return (
                    <button
                      key={sen}
                      onClick={() => toggleSeniority(sen)}
                      className={`btn btn-sm ${isSelected ? 'btn-primary' : 'btn-secondary'}`}
                      style={{ textTransform: 'capitalize' }}
                    >
                      {sen}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Veto Filters (Excluded Companies & Keywords) */}
          <div className="glass-panel" style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 18 }}>
            <h3 style={{ fontSize: '1.1rem', display: 'flex', alignItems: 'center', gap: 8 }}>
              <ShieldAlert size={18} color="var(--accent-rose)" />
              Stage 1 Hard Veto Lists
            </h3>

            <div>
              <label style={{ fontSize: '0.78rem', color: 'var(--text-dim)', fontWeight: 600 }}>Excluded Companies (Instant Veto)</label>
              <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                <input
                  type="text"
                  value={newCompany}
                  onChange={e => setNewCompany(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && handleAddCompany()}
                  placeholder="Block company..."
                  className="input-field"
                  style={{ fontSize: '0.84rem' }}
                />
                <button onClick={handleAddCompany} className="btn btn-secondary btn-sm">Add</button>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
                {excludedCompanies.map((c, i) => (
                  <span key={i} className="badge" style={{ background: 'rgba(239, 68, 68, 0.15)', color: '#fca5a5', border: '1px solid rgba(239, 68, 68, 0.3)' }}>
                    ✕ {c}
                    <button
                      onClick={() => setExcludedCompanies(excludedCompanies.filter((_, idx) => idx !== i))}
                      style={{ background: 'transparent', border: 'none', color: '#fca5a5', cursor: 'pointer', marginLeft: 4 }}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            </div>

            <div>
              <label style={{ fontSize: '0.78rem', color: 'var(--text-dim)', fontWeight: 600 }}>Excluded Keywords (Disqualifiers)</label>
              <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                <input
                  type="text"
                  value={newKeyword}
                  onChange={e => setNewKeyword(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && handleAddKeyword()}
                  placeholder="Block keyword..."
                  className="input-field"
                  style={{ fontSize: '0.84rem' }}
                />
                <button onClick={handleAddKeyword} className="btn btn-secondary btn-sm">Add</button>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
                {excludedKeywords.map((k, i) => (
                  <span key={i} className="badge" style={{ background: 'rgba(239, 68, 68, 0.15)', color: '#fca5a5', border: '1px solid rgba(239, 68, 68, 0.3)' }}>
                    ✕ {k}
                    <button
                      onClick={() => setExcludedKeywords(excludedKeywords.filter((_, idx) => idx !== i))}
                      style={{ background: 'transparent', border: 'none', color: '#fca5a5', cursor: 'pointer', marginLeft: 4 }}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: Connectors & Integrations */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
          {/* Active Connectors */}
          <div className="glass-panel" style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 16 }}>
            <h3 style={{ fontSize: '1.1rem', display: 'flex', alignItems: 'center', gap: 8 }}>
              <Globe size={18} color="var(--accent-cyan)" />
              Active Job Sources ($0 Cost Public Connectors)
            </h3>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: 12, background: 'rgba(255, 255, 255, 0.02)', borderRadius: 8 }}>
                <div>
                  <h4 style={{ fontSize: '0.92rem', color: '#fff' }}>Arbeitnow Job Board API</h4>
                  <span style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>Free European & Global Remote tech jobs</span>
                </div>
                <span className="badge badge-emerald">Connected</span>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: 12, background: 'rgba(255, 255, 255, 0.02)', borderRadius: 8 }}>
                <div>
                  <h4 style={{ fontSize: '0.92rem', color: '#fff' }}>Remotive Software Dev API</h4>
                  <span style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>Handpicked remote tech opportunities</span>
                </div>
                <span className="badge badge-emerald">Connected</span>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: 12, background: 'rgba(255, 255, 255, 0.02)', borderRadius: 8 }}>
                <div>
                  <h4 style={{ fontSize: '0.92rem', color: '#fff' }}>Hacker News "Who is Hiring?"</h4>
                  <span style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>Algolia thread parser for founder & engineer postings</span>
                </div>
                <span className="badge badge-emerald">Connected</span>
              </div>
            </div>
          </div>

          {/* AI Ranking Engine Model Selection */}
          <div className="glass-panel" style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 16 }}>
            <h3 style={{ fontSize: '1.1rem', display: 'flex', alignItems: 'center', gap: 8 }}>
              <Cpu size={18} color="var(--accent-emerald)" />
              AI Ranking Engine Harness
            </h3>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div
                onClick={() => setActiveLlm('gemini')}
                style={{
                  padding: 16,
                  borderRadius: 10,
                  cursor: 'pointer',
                  background: activeLlm === 'gemini' ? 'rgba(99, 102, 241, 0.15)' : 'rgba(255, 255, 255, 0.02)',
                  border: activeLlm === 'gemini' ? '1px solid var(--accent-primary)' : '1px solid var(--border-subtle)',
                }}
              >
                <div style={{ fontWeight: 700, fontSize: '0.92rem', color: '#fff', marginBottom: 4 }}>
                  Google Gemini 2.0
                </div>
                <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                  Cloud frontier speed, 1M context, high reasoning fidelity.
                </p>
              </div>

              <div
                onClick={() => setActiveLlm('ollama')}
                style={{
                  padding: 16,
                  borderRadius: 10,
                  cursor: 'pointer',
                  background: activeLlm === 'ollama' ? 'rgba(99, 102, 241, 0.15)' : 'rgba(255, 255, 255, 0.02)',
                  border: activeLlm === 'ollama' ? '1px solid var(--accent-primary)' : '1px solid var(--border-subtle)',
                }}
              >
                <div style={{ fontWeight: 700, fontSize: '0.92rem', color: '#fff', marginBottom: 4 }}>
                  Local Ollama (Llama 3.2)
                </div>
                <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                  100% offline, zero data leaves your local machine.
                </p>
              </div>
            </div>
          </div>

          {/* Cloud Storage & Messaging Integrations */}
          <div className="glass-panel" style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <h3 style={{ fontSize: '1.1rem', display: 'flex', alignItems: 'center', gap: 8 }}>
              <HardDrive size={18} color="var(--accent-primary)" />
              Storage & Channels
            </h3>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <h4 style={{ fontSize: '0.88rem', color: '#fff' }}>Google Drive Storage Provider</h4>
                <p style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>Encrypted OAuth token exchange</p>
              </div>
              <button className="btn btn-secondary btn-sm">Configure</button>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 10, borderTop: '1px solid var(--border-subtle)' }}>
              <div>
                <h4 style={{ fontSize: '0.88rem', color: '#fff' }}>Telegram Alert Bot</h4>
                <p style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>Long-polling local bot notifications</p>
              </div>
              <button className="btn btn-secondary btn-sm">Setup Bot</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
