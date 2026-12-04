/**
 * Dev-only visual check of every pet stage × mood (DESIGN.md 3.6): open `/pet-gallery.html`
 * (`?theme=dark` for dark). Not part of the build (only index.html is an entry).
 */
import { createRoot } from 'react-dom/client';
import '../design/tokens.css';
import '../design/app.css';
import { PetSprite } from '../features/pet/PetSprite';
import { MOOD_LABEL, type Mood, STAGES } from '../features/pet/pet';

const moods: Mood[] = ['happy', 'good', 'normal', 'sad', 'sick'];
const theme = new URLSearchParams(location.search).get('theme');
if (theme) document.documentElement.setAttribute('data-theme', theme);

function Gallery() {
  return (
    <main style={{ padding: 16, background: 'var(--bg)', color: 'var(--text)', minHeight: '100vh' }}>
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
                  <PetSprite stage={s} mood={m} size={104} crack={s === 0 && m === 'good'} />
                </td>
              ))}
              <td style={{ padding: 2 }}>
                <PetSprite stage={s} mood="normal" size={104} pose="focus" />
              </td>
              <td style={{ padding: 2 }}>
                <PetSprite stage={s} mood="good" size={40} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<Gallery />);
