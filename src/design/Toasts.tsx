import { useToasts } from '../store/toast';
import { Icon } from './Icon';

export function Toasts() {
  const { toasts, dismiss } = useToasts();
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast glass toast--${t.tone ?? 'info'}`}>
          <span>{t.message}</span>
          {t.action && (
            <button
              className="btn btn--small"
              onClick={() => {
                t.action!.run();
                dismiss(t.id);
              }}
            >
              {t.action.label}
            </button>
          )}
          <button className="btn btn--ghost btn--icon btn--tiny" onClick={() => dismiss(t.id)} aria-label="閉じる">
            <Icon name="close" size={12} />
          </button>
        </div>
      ))}
    </div>
  );
}
