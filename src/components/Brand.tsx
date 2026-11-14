export function Brand({ href = '/' }: { href?: string }) {
  return (
    <a className="brand" href={href} aria-label="Amartu — главная">
      <span className="brand-mark" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      <span>
        amartu<span className="brand-dot">.</span>
      </span>
    </a>
  );
}
