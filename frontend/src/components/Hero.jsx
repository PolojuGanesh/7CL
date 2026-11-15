function Hero() {
  return (
    <section className="hero" id="home">
      <div className="hero-content page-shell">
        <div className="hero-copy">
          <p className="eyebrow">
            <span className="eyebrow-line" /> SEVEN CRICKET LEAGUE
          </p>
          <h1>
            Your league.
            <br />
            <span>Your auction.</span>
          </h1>
          <p className="hero-description">
            Create a room, invite your friends, and build your cricket team
            through a live auction.
          </p>
          <div className="hero-actions">
            <a className="button button-gold button-large" href="/register">
              Get started
            </a>
            <a
              className="button button-outline button-large"
              href="#how-it-works"
            >
              How it works
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}

export default Hero;
