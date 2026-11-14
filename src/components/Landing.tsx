import {
  ArrowRight,
  ArrowUpRight,
  Check,
  GitBranch,
  History,
  Layers3,
  MessageCircle,
  MousePointer2,
  Sparkles,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, type Account } from '../lib/api';
import { Brand } from './Brand';
import { ThemePicker, ThemeGallery } from './ThemePicker';
import { BoardPreview } from './BoardPreview';

export default function Landing() {
  const [user, setUser] = useState<Account | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    api<{ user: Account | null }>('/api/me', { signal: controller.signal })
      .then((data) => setUser(data.user))
      .catch(() => undefined);
    return () => controller.abort();
  }, []);
  const startUrl = user ? '/?dashboard=1' : '/?dashboard=1&auth=register';
  return (
    <div className="landing">
      <a href="#main" className="skip-link">
        К содержимому
      </a>
      <header className="site-header">
        <div className="site-nav">
          <Brand />
          <nav aria-label="Главная навигация">
            <a href="#possibilities">Возможности</a>
            <a href="#workflow">Как это работает</a>
            <a href="#appearance">Оформление</a>
          </nav>
          <div className="nav-actions">
            <ThemePicker />
            <a className="button-quiet login-link" href="/?dashboard=1">
              {user ? 'Мои доски' : 'Войти'}
            </a>
            <a className="button-primary nav-start" href={startUrl}>
              Начать работу <ArrowUpRight size={15} />
            </a>
          </div>
        </div>
      </header>
      <main id="main">
        <section className="hero section-container">
          <div className="hero-glow" aria-hidden="true" />
          <p className="eyebrow">Общее пространство для ваших идей</p>
          <h1>
            Хорошие идеи
            <br />
            начинаются <span>вместе.</span>
          </h1>
          <p className="hero-description">
            Собирайте мысли, стройте схемы и находите решения с командой.
            <br className="desktop-break" /> Всё на одной бесконечной доске.
          </p>
          <div className="hero-actions">
            <a className="button-primary button-large" href={startUrl}>
              {user ? 'Открыть мои доски' : 'Создать своё пространство'}
              <ArrowRight size={18} />
            </a>
            <a className="button-secondary button-large" href="#board-preview">
              Посмотреть, как это выглядит
            </a>
          </div>
          <div id="board-preview" className="hero-preview">
            <BoardPreview />
          </div>
          <p className="preview-caption">Идеи, планы и обсуждения — рядом друг с другом.</p>
        </section>
        <section id="possibilities" className="section-container features-section">
          <div className="section-heading">
            <p className="eyebrow">Простор для работы</p>
            <h2>
              Когда всё перед глазами,
              <br />
              <span>думать легче.</span>
            </h2>
            <p>
              От первой заметки до общего плана. Столько инструментов, сколько нужно вашему замыслу.
            </p>
          </div>
          <div className="feature-grid">
            <article className="feature-card feature-card-wide">
              <div className="feature-illustration">
                <span className="mini-node">Мысль</span>
                <span className="mini-connection" />
                <span className="mini-node mini-node-accent">Схема</span>
                <span className="mini-connection" />
                <span className="mini-node">Решение</span>
              </div>
              <GitBranch size={23} />
              <h3>Придайте мыслям форму</h3>
              <p>
                Стикеры, текст, рисунки и связанные стрелками идеи. Соберите главное в отдельные
                фреймы.
              </p>
            </article>
            <article className="feature-card">
              <div className="feature-icon">
                <MessageCircle size={25} />
              </div>
              <h3>Обсуждайте в контексте</h3>
              <p>
                Совместная работа и комментарии прямо у объекта. Ответы и решения остаются рядом с
                идеей.
              </p>
            </article>
            <article className="feature-card">
              <div className="feature-icon">
                <History size={25} />
              </div>
              <h3>Возвращайтесь к удачным версиям</h3>
              <p>
                Сохраняйте снимки холста, восстанавливайте состояние и следите за подтверждением
                сохранения.
              </p>
            </article>
          </div>
        </section>
        <section id="workflow" className="section-container workflow-section">
          <div className="section-heading">
            <p className="eyebrow">Понятно с первого шага</p>
            <h2>
              Откройте доску.
              <br />
              <span>Дальше — ваши идеи.</span>
            </h2>
          </div>
          <div className="workflow-grid">
            {[
              {
                icon: Layers3,
                title: 'Своё пространство',
                text: 'Создайте аккаунт и место для личных проектов или команды.',
              },
              {
                icon: MousePointer2,
                title: 'Первый набросок',
                text: 'Начните с чистой доски или выберите готовый рабочий шаблон.',
              },
              {
                icon: MessageCircle,
                title: 'Общее решение',
                text: 'Добавьте коллег, распределите доступ и обсуждайте идеи вместе.',
              },
            ].map(({ icon: Icon, title, text }) => (
              <article key={title}>
                <Icon size={22} />
                <h3>{title}</h3>
                <p>{text}</p>
              </article>
            ))}
          </div>
        </section>
        <section id="appearance" className="section-container appearance-section">
          <div className="section-heading">
            <p className="eyebrow">Немного вашего характера</p>
            <h2>
              Рабочее настроение.
              <br />
              <span>На ваш вкус.</span>
            </h2>
            <p>
              Двенадцать оформлений — от спокойного графита до сезонных оттенков. Выберите любое и
              посмотрите, как меняется Amartu.
            </p>
          </div>
          <ThemeGallery />
          <p className="section-note">
            <Check size={14} /> Оформление сохраняется в вашем браузере.
          </p>
        </section>
        <section className="section-container assistant-intro">
          <div className="assistant-symbol">
            <Sparkles size={25} />
          </div>
          <div>
            <p className="eyebrow">В будущих обновлениях</p>
            <h3>Здесь будет ваш ИИ-помощник.</h3>
            <p>
              Небольшой чат для работы с идеями и доской. Мы предусмотрели для него место —
              подключение появится позже.
            </p>
          </div>
        </section>
        <section id="start" className="section-container final-cta">
          <div className="cta-glow" aria-hidden="true" />
          <h2>
            Дайте следующей идее
            <br />
            <span>своё пространство.</span>
          </h2>
          <p>Начните с одной доски. Всё остальное сложится в процессе.</p>
          <a className="button-primary button-large" href={startUrl}>
            {user ? 'Перейти к доскам' : 'Приступить к работе'}
            <ArrowRight size={18} />
          </a>
        </section>
      </main>
      <footer className="site-footer section-container">
        <Brand />
        <span>Пространство для совместных идей.</span>
        <a href="/?dashboard=1">
          {user ? 'Мои доски' : 'Войти в Amartu'}
          <ArrowUpRight size={14} />
        </a>
      </footer>
    </div>
  );
}
