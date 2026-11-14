import { useEffect } from 'react';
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
import { awareness } from './lib/yjs';
import { getLocalUser } from './lib/user';
import { useCanvasStore } from './stores/canvasStore';

function App({
  readOnly = false,
  title,
  role = 'editor',
}: {
  readOnly?: boolean;
  title?: string;
  role?: string;
}) {
  const { contextMenu, setContextMenu, isTemplatesOpen, setTemplatesOpen } = useCanvasStore();

  useEffect(() => {
    const user = getLocalUser();
    awareness.setLocalStateField('user', user);
  }, []);

  return (
    <div
      className="relative w-screen h-screen overflow-hidden bg-gray-50 select-none"
      onContextMenu={(e) => e.preventDefault()}
    >
      <BoardHeader readOnly={readOnly} title={title} />
      {!readOnly && <Toolbar />}
      <SyncStatus />
      {!readOnly && <SelectionMenu />}
      {!readOnly && <TextEditor />}
      <ZoomControls />
      <RemoteCursors />
      {syncConfig.managed && <CommentsPanel role={role} />}

      {!readOnly && contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          onClose={() => setContextMenu(null)}
          onOpenTemplates={() => setTemplatesOpen(true)}
        />
      )}

      {!readOnly && isTemplatesOpen && <TemplatesModal onClose={() => setTemplatesOpen(false)} />}

      <Canvas readOnly={readOnly} />
    </div>
  );
}

export default App;
