function Footer() {
  return (
    <footer className="site-footer">
      <div className="page-shell footer-inner">
        <a className="brand footer-brand" href="#home">
          <span className="brand-mark">7CL</span>
          <span className="brand-divider" />
          <span className="brand-caption">SEVEN CRICKET LEAGUE</span>
        </a>
        <p>Built for the love of the game.</p>
        <span className="footer-copyright">
          {`© ${new Date().getFullYear()} 7CL. ALL RIGHTS RESERVED.`}
        </span>
      </div>
    </footer>
  );
}

export default Footer;
