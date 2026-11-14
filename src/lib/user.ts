export interface User {
  name: string;
  color: string;
}

export function getLocalUser(): User {
  const colors = [
    '#ef4444',
    '#f97316',
    '#f59e0b',
    '#10b981',
    '#3b82f6',
    '#6366f1',
    '#8b5cf6',
    '#ec4899',
  ];
  const names = ['Александр', 'Мария', 'Иван', 'Ольга', 'Дмитрий', 'Анна', 'Сергей', 'Екатерина'];

  const stored = localStorage.getItem('amartu_user');
  if (stored) return JSON.parse(stored);

  const user = {
    name: names[Math.floor(Math.random() * names.length)],
    color: colors[Math.floor(Math.random() * colors.length)],
  };
  localStorage.setItem('amartu_user', JSON.stringify(user));
  return user;
}
