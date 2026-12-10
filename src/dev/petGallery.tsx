/**
 * Dev-only visual check of every pet stage × mood (DESIGN.md 3.6): open `/pet-gallery.html`
 * (`?theme=dark` for dark, `?kind=girl` or `?kind=tama` for one look, `?skins=1` for the skins,
 * `?work=1` for the moving 「がんばる」 loops of Focus). Not part of the build
 * (only index.html is an entry).
 */
import { createRoot } from 'react-dom/client';
import '../design/tokens.css';
import '../design/app.css';
import type { PetKind } from '../db/types';
import { PetSprite } from '../features/pet/PetSprite';
import { WORK_ANIMS } from '../features/pet/work';
import { DEFAULT_PET_NAMES, KIND_LABEL, MOOD_LABEL, type Mood, PET_KINDS, SKINS, STAGES } from '../features/pet/pet';

const moods: Mood[] = ['happy', 'good', 'normal', 'sad', 'sick'];
const params = new URLSearchParams(location.search);
const theme = params.get('theme');
if (theme) document.documentElement.setAttribute('data-theme', theme);
const only = params.get('kind');
const kinds = PET_KINDS.filter((k) => !only || k === only);
const skins = params.has('skins');
const work = params.has('work');

function WorkTable({ kind }: { kind: PetKind }) {
  return (
    <table style={{ borderCollapse: 'collapse' }}>
      <tbody>
        {WORK_ANIMS.map((a) => (
          <tr key={a}>
            <th style={{ padding: 4, fontSize: 12, textAlign: 'right' }}>{a}</th>
            {STAGES.map((st, s) => (
              <td key={st.name} style={{ padding: 2 }}>
                <PetSprite kind={kind} stage={s} mood="normal" size={104} pose="focus" work={a} />
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function SkinTable({ kind }: { kind: PetKind }) {
  return (
    <table style={{ borderCollapse: 'collapse' }}>
      <tbody>
        {SKINS.map((sk) => (
          <tr key={sk.id}>
            <th style={{ padding: 4, fontSize: 12, textAlign: 'right' }}>{sk.name}</th>
            {STAGES.map((st, s) => (
              <td key={st.name} style={{ padding: 2 }}>
                <PetSprite kind={kind} skin={sk.id} stage={s} mood="happy" size={104} />
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Table({ kind }: { kind: PetKind }) {
  return (
    <table style={{ borderCollapse: 'collapse' }}>
      <thead>
        <tr>
          <th />
          {moods.map((m) => (
            <th key={m} style={{ padding: 4, fontSize: 12 }}>
              {MOOD_LABEL[m]}
            </th>
          ))}
          <th style={{ padding: 4, fontSize: 12 }}>がんばる</th>
          <th style={{ padding: 4, fontSize: 12 }}>小</th>
        </tr>
      </thead>
      <tbody>
        {STAGES.map((st, s) => (
          <tr key={st.name}>
            <th style={{ padding: 4, fontSize: 12, textAlign: 'right' }}>{st.name}</th>
            {moods.map((m) => (
              <td key={m} style={{ padding: 2 }}>
                <PetSprite kind={kind} stage={s} mood={m} size={104} crack={s === 0 && m === 'good'} />
              </td>
            ))}
            <td style={{ padding: 2 }}>
              <PetSprite kind={kind} stage={s} mood="normal" size={104} pose="focus" />
            </td>
            <td style={{ padding: 2 }}>
              <PetSprite kind={kind} stage={s} mood="good" size={40} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Gallery() {
  return (
    <main style={{ padding: 16, background: 'var(--bg)', color: 'var(--text)', minHeight: '100vh' }}>
      {kinds.map((k) => (
        <section key={k} data-kind={k}>
          <h2 style={{ fontSize: 14, margin: '4px 0' }}>
            {DEFAULT_PET_NAMES[k]}({KIND_LABEL[k]})
          </h2>
          {work ? <WorkTable kind={k} /> : skins ? <SkinTable kind={k} /> : <Table kind={k} />}
        </section>
      ))}
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<Gallery />);
