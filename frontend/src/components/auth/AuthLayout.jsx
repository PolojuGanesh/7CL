function AuthLayout({
  title,
  description,
  children,
  footer,
  variant = "login",
}) {
  return (
    <main className={`auth-page auth-page-${variant}`}>
      <section className="auth-shell" aria-labelledby="auth-title">
        <a className="brand auth-brand" href="/" aria-label="7CL home">
          <span className="brand-mark">7CL</span>
          <span className="brand-divider" />
          <span className="brand-caption">SEVEN CRICKET LEAGUE</span>
        </a>
        <div className="auth-form-wrap">
          <h1 id="auth-title">{title}</h1>
          <p className="auth-description">{description}</p>
          {children}
          <div className="auth-footer">{footer}</div>
        </div>
      </section>
    </main>
  );
}

export default AuthLayout;
