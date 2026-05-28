import './styles.css';

const products = [
  {
    name: 'Stellorbit',
    description: 'Service governance, routing, traffic shifting, and lifecycle policy management.',
  },
  {
    name: 'Stellnula',
    description: 'Configuration center for dynamic configuration delivery and management.',
  },
  {
    name: 'Stellspec',
    description: 'Observability log search and storage workflows for OpenTelemetry data.',
  },
  {
    name: 'Stellflow',
    description: 'Message queue and event-driven middleware operations.',
  },
];

document.querySelector<HTMLDivElement>('#app')!.innerHTML = `
  <main class="shell">
    <section class="intro">
      <p class="eyebrow">StellCloud</p>
      <h1>Unified middleware operations</h1>
      <p class="summary">
        A TypeScript web entry point for operating Stell middleware products from one cloud console.
      </p>
    </section>
    <section class="product-grid" aria-label="Middleware products">
      ${products
        .map(
          (product) => `
            <article class="product-card">
              <h2>${product.name}</h2>
              <p>${product.description}</p>
            </article>
          `,
        )
        .join('')}
    </section>
  </main>
`;
