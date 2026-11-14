import { useEffect, useState, type FormEvent } from 'react';
import { api, type Account } from '../lib/api';

interface Member extends Account {
  role: string;
}
const roles = {
  owner: 'Владелец',
  editor: 'Редактор',
  commenter: 'Комментатор',
  viewer: 'Читатель',
};

export function WorkspaceMembers({
  workspaceId,
  canManage,
  onRoleChanged,
}: {
  workspaceId: string;
  canManage: boolean;
  onRoleChanged: () => void;
}) {
  const [members, setMembers] = useState<Member[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    api<{ members: Member[] }>(`/api/workspaces/${workspaceId}/members`, {
      signal: controller.signal,
    })
      .then((data) => setMembers(data.members))
      .catch((error) => {
        if (!controller.signal.aborted) setError(error.message);
      });
    return () => controller.abort();
  }, [workspaceId]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setError('');
    try {
      const { member } = await api<{ member: Member }>(`/api/workspaces/${workspaceId}/members`, {
        method: 'POST',
        body: JSON.stringify(Object.fromEntries(new FormData(form))),
      });
      setMembers((current) => [...current.filter((item) => item.id !== member.id), member]);
      form.reset();
      onRoleChanged();
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Не удалось изменить роль.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-10 border-t border-gray-200 pt-6">
      <h2 className="mb-4 text-lg font-semibold">Участники пространства</h2>
      {error && (
        <p role="alert" className="mb-4 text-sm text-red-600">
          {error}
        </p>
      )}
      <ul className="mb-5 space-y-2">
        {members.map((member) => (
          <li key={member.id} className="flex flex-wrap justify-between gap-2 text-sm">
            <span>
              {member.displayName} · {member.email}
            </span>
            <span className="text-gray-500">{roles[member.role as keyof typeof roles]}</span>
          </li>
        ))}
      </ul>
      {canManage && (
        <form onSubmit={save} className="flex flex-wrap gap-3">
          <input
            name="email"
            type="email"
            required
            placeholder="Email зарегистрированного коллеги"
            aria-label="Email участника"
            className="min-w-56 flex-1 rounded-lg border p-2 text-sm"
          />
          <select
            name="role"
            aria-label="Роль участника"
            defaultValue="editor"
            className="rounded-lg border bg-white p-2 text-sm"
          >
            {Object.entries(roles).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <button
            disabled={busy}
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm text-white disabled:opacity-50"
          >
            Сохранить роль
          </button>
        </form>
      )}
    </section>
  );
}
