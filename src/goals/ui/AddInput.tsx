import { useState } from 'react';
import { Plus } from '@phosphor-icons/react';
import { t } from '../../i18n/index';

/** Поле «добавить…»: Enter добавляет и очищает */
export function AddInput({ placeholder, onAdd, className }: { placeholder: string; onAdd: (v: string) => void; className?: string }) {
  const [v, setV] = useState('');
  const add = () => {
    const t = v.trim();
    if (!t) return;
    onAdd(t);
    setV('');
  };
  return (
    <div className={'gl-add' + (className ? ' ' + className : '')}>
      <Plus size={16} />
      <input
        value={v}
        placeholder={placeholder}
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault();
            add();
          }
        }}
        enterKeyHint="done"
      />
      {v.trim() && (
        <button className="btn btn-sm btn-primary" onClick={add}>
          {t('Добавить')}
        </button>
      )}
    </div>
  );
}
