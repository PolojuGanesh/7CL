const steps = [
  {
    number: "01",
    title: "Create a room",
    description: "Set up a private league for your group.",
  },
  {
    number: "02",
    title: "Invite your friends",
    description: "Share your room and bring everyone together.",
  },
  {
    number: "03",
    title: "Build your team",
    description: "Bid live and draft a squad to compete.",
  },
];

function HowItWorks() {
  return (
    <section className="how-section section-pad" id="how-it-works">
      <div className="page-shell how-layout">
        <div className="how-heading">
          <p className="eyebrow">
            <span className="eyebrow-line" /> GET STARTED
          </p>
          <h2>
            Three simple <span>steps.</span>
          </h2>
        </div>
        <div className="steps-list">
          {steps.map((step) => (
            <article className="step" key={step.number}>
              <span className="step-index">{step.number}</span>
              <div>
                <h3>{step.title}</h3>
                <p>{step.description}</p>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

export default HowItWorks;
