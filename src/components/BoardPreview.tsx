import {
  ArrowUpRight,
  Check,
  MessageCircle,
  MousePointer2,
  Plus,
  StickyNote,
  Type,
  Undo2,
} from 'lucide-react';

export function BoardPreview({ compact = false }: { compact?: boolean }) {
  return (
    <div
      className={`board-preview ${compact ? 'board-preview-compact' : ''}`}
      aria-label="Пример совместной доски"
    >
      <div className="preview-topbar">
        <span className="preview-logo">a.</span>
        <span>Запуск нового продукта</span>
        <span className="preview-members">
          <i>АК</i>
          <i>МП</i>
          <i>+2</i>
        </span>
      </div>
      <div className="preview-tools" aria-hidden="true">
        <MousePointer2 size={17} />
        <StickyNote size={17} />
        <Type size={17} />
        <Plus size={17} />
        <Undo2 size={17} />
      </div>
      <div className="preview-frame">
        <span className="preview-frame-label">От идеи к первому шагу</span>
        <div className="preview-sticky sticky-idea">
          <small>Идея</small>
          <strong>
            А если сделать
            <br />
            это проще?
          </strong>
          <span>
            Меньше шагов.
            <br />
            Больше смысла.
          </span>
        </div>
        <span className="preview-connector connector-one" aria-hidden="true" />
        <div className="preview-sticky sticky-plan">
          <small>План</small>
          <strong>
            Собрать первый
            <br />
            прототип
          </strong>
          <span>
            <Check size={12} /> Обсудить с командой
          </span>
          <span>
            <Check size={12} /> Выбрать направление
          </span>
        </div>
        <span className="preview-connector connector-two" aria-hidden="true" />
        <div className="preview-sticky sticky-result">
          <small>Следующий шаг</small>
          <strong>
            Проверить идею
            <br />
            на практике
          </strong>
          <ArrowUpRight size={24} />
        </div>
      </div>
      <div className="preview-cursor">
        <MousePointer2 size={20} fill="currentColor" />
        <span>Мария</span>
      </div>
      <div className="preview-comment">
        <MessageCircle size={15} />
        <span>Отлично, давайте попробуем!</span>
      </div>
      <div className="preview-zoom">
        −<span>100%</span>+
      </div>
    </div>
  );
}
