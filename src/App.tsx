import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Canvas } from './components/Canvas';
import { Toolbar } from './components/Toolbar';
import { TextEditor } from './components/TextEditor';
import { ZoomControls } from './components/ZoomControls';
import { SelectionMenu } from './components/SelectionMenu';
import { RemoteCursors } from './components/RemoteCursors';
import { ContextMenu } from './components/ContextMenu';
import { TemplatesModal } from './components/TemplatesModal';
import { SyncStatus } from './components/SyncStatus';
import { BoardHeader } from './components/BoardHeader';
import { CommentsPanel } from './components/CommentsPanel';
import { syncConfig } from './lib/config';
import { Sparkles } from 'lucide-react';
import { awareness, getBoardRole, subscribeToBoardRole } from './lib/yjs';
import { getLocalUser } from './lib/user';
import { useCanvasStore } from './stores/canvasStore';
import { MindMapControls } from './components/MindMapControls';
import { MindMapLinksDialog } from './components/MindMapLinksDialog';
import { KanbanEditor } from './components/KanbanEditor';
import { TableEditor } from './components/TableEditor';
import { DocumentEditor } from './components/DocumentEditor';
import { ObjectArrangement } from './components/ObjectArrangement';
import { BoardPresentation } from './components/BoardPresentation';

function App({
  title,
  workspaceId,
  role = 'editor',
  onTitleChanged,
}: {
  title?: string;
  workspaceId?: string;
  role?: string;
  onTitleChanged?: (title: string) => void;
}) {
  const { contextMenu, setContextMenu, libraryMode, setLibraryMode, setEditingId } =
    useCanvasStore();
  const liveRole = useSyncExternalStore(subscribeToBoardRole, getBoardRole);
  const currentRole = liveRole === undefined ? role : liveRole;
  const readOnly = currentRole !== 'owner' && currentRole !== 'editor';
  const [showMinimap, setShowMinimap] = useState(false);
  const [arrangementOpen, setArrangementOpen] = useState(false);
  const [presenting, setPresenting] = useState(false);
  const presentationTrigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const user = getLocalUser();
    awareness.setLocalStateField('user', user);
  }, []);

  useEffect(() => {
    if (!readOnly) return;
    setContextMenu(null);
    setLibraryMode(null);
    setEditingId(null);
    setArrangementOpen(false);
  }, [readOnly, setContextMenu, setLibraryMode, setEditingId]);

  if (currentRole === null)
    return (
      <main className="app-loading">
        <section className="auth-form-card">
          <h1 className="mb-4 text-xl font-semibold">Доска недоступна</h1>
          <p role="alert" className="mb-6">
            Доступ к доске закрыт или сессия истекла.
          </p>
          <a href="/?dashboard=1" className="button-primary">
            Войти или выбрать доску
          </a>
        </section>
      </main>
    );

  return (
    <div className="editor-shell theme-scope relative w-screen h-screen overflow-hidden select-none">
      <div hidden={presenting}>
        <BoardHeader
          readOnly={readOnly}
          title={title}
          workspaceId={workspaceId}
          onTitleChanged={onTitleChanged}
          onOpenArrangement={() => setArrangementOpen(true)}
          onPresent={() => setPresenting(true)}
          presentationRef={presentationTrigger}
        />
        {!readOnly && <Toolbar />}
        <SyncStatus />
        {!readOnly && <SelectionMenu onOpenArrangement={() => setArrangementOpen(true)} />}
        {!readOnly && <MindMapControls />}
        <MindMapLinksDialog readOnly={readOnly} />
        <KanbanEditor readOnly={readOnly} />
        <TableEditor readOnly={readOnly} />
        <DocumentEditor readOnly={readOnly} />
        {!readOnly && <TextEditor />}
        <ZoomControls showMinimap={showMinimap} onMinimapChange={setShowMinimap} />
        <RemoteCursors />
        {!showMinimap && (
          <aside className="editor-assistant" aria-label="Будущий помощник">
            <Sparkles size={17} />
            <span>
              Здесь будет помощник<small>Чат появится в будущем обновлении</small>
            </span>
          </aside>
        )}
        {syncConfig.managed && <CommentsPanel role={currentRole} />}

        {!readOnly && contextMenu && (
          <ContextMenu
            x={contextMenu.x}
            y={contextMenu.y}
            onClose={() => setContextMenu(null)}
            onOpenTemplates={() => setLibraryMode('templates')}
            onOpenArrangement={() => setArrangementOpen(true)}
          />
        )}
        {!readOnly && arrangementOpen && (
          <ObjectArrangement onClose={() => setArrangementOpen(false)} />
        )}

        {!readOnly && libraryMode && (
          <TemplatesModal initialMode={libraryMode} onClose={() => setLibraryMode(null)} />
        )}
      </div>
      {presenting && (
        <BoardPresentation
          onClose={() => {
            setPresenting(false);
            requestAnimationFrame(() => presentationTrigger.current?.focus());
          }}
        />
      )}
      <Canvas readOnly={readOnly || presenting} />
    </div>
  );
}

export default App;
