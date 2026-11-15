function LeagueStats() {
  return (
    <section className="league-strip" aria-label="League highlights">
      <div className="page-shell league-strip-inner">
        <div className="strip-label">
          <span className="strip-symbol">✳</span> THE LEAGUE AT A GLANCE
        </div>
        <div className="strip-stat">
          <strong>
            2.4K<span>+</span>
          </strong>
          <small>PLAYERS</small>
        </div>
        <div className="strip-stat">
          <strong>
            180<span>+</span>
          </strong>
          <small>TEAMS BUILT</small>
        </div>
        <div className="strip-stat">
          <strong>
            ₹ 12<span>Cr</span>
          </strong>
          <small>IN AUCTION BUDGETS</small>
        </div>
        <div className="strip-stat">
          <strong>
            24<span>/7</span>
          </strong>
          <small>CRICKET ENERGY</small>
        </div>
      </div>
    </section>
  );
}

export default LeagueStats;
