<template>
  <article ref="market" class="market-index-page">
    <section class="market-lead"><p class="eyebrow">Market research · Public price archive</p>
    <h1>Market Indexes</h1>
    <p class="muted">See how a tracked basket of cards in each game has moved. These experimental benchmarks use fixed samples of price guides, not sales or the value of the whole market. Each market has its own sample. Compare these benchmarks with their stated scope, not with a different basket’s returns.</p></section>
    <p id="market-status" role="status" class="caption muted"></p>
    <div id="market-games" class="market-games" role="group" aria-label="Choose a trading card game"></div>
    <section class="panel index-card" id="index-card" aria-labelledby="index-name" hidden>
    <div class="chart-header"><div><h2 id="index-name"></h2><p id="index-scope" class="caption muted"></p><output class="index-value" id="index-level">—</output><p class="caption muted" id="index-latest"></p></div>
    <div class="index-periods" role="group" aria-label="Index chart period"><button type="button" class="chip" data-period="30">30D</button><button type="button" class="chip" data-period="90">90D</button><button type="button" class="chip" data-period="all">All</button></div></div>
    <div class="index-plot" id="index-plot">
    <div id="index-y" class="index-y" aria-hidden="true"></div>
    <svg id="index-chart" role="img" viewBox="0 0 640 240" preserveAspectRatio="none">
    <g id="index-coverage-bands" aria-hidden="true"></g>
    <path id="index-grid" fill="none" stroke="currentColor" stroke-dasharray="3 6" opacity=".2"/>
    <path id="index-baseline" fill="none" stroke="currentColor" stroke-dasharray="5 6" opacity=".4"/>
    <path id="index-area" fill="currentColor" opacity=".13"/>
    <path id="index-line" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
    <g id="index-points"></g>
    </svg>
    <p id="index-plot-empty" class="muted" hidden>Not enough comparable observations for this period.</p>
    </div>
    <div class="index-x"><span id="index-start">—</span><span id="index-end">—</span></div>
    <div id="index-year-ticks" class="index-year-ticks" aria-label="Year markers" hidden></div>
    <p id="index-gap-note" class="caption muted" hidden></p>
    <div class="index-notes"><strong id="index-move"></strong><span id="index-coverage" class="caption muted"></span></div>
    <details class="index-details"><summary>View recorded dates</summary>
    <div class="index-table-wrap"><table aria-label="Published observations for selected range"><thead><tr><th>Date</th><th>Index</th><th>Coverage</th></tr></thead><tbody id="index-observations"></tbody></table></div></details>
    <details class="index-details" id="index-basket-detail"><summary><span id="basket-heading">Cards in this index</span> <span id="index-basket-total"></span></summary>
    <p id="index-basket-caption" class="caption muted"></p>
    <div class="basket-filters"><label for="basket-find"><span id="basket-search-label">Find a card</span><input class="input" id="basket-find" type="search" placeholder="Card name or number" autocomplete="off"></label>
    <label for="basket-set"><span id="basket-set-label">Set</span><select class="input" id="basket-set"><option value="">All sets</option></select></label></div>
    <p id="index-basket-results" class="caption muted" role="status" aria-live="polite"></p>
    <ul class="basket-list" id="index-basket"></ul>
    <button class="btn basket-more" id="basket-more" type="button" hidden>Show more cards</button></details>
    </section>
    <section class="panel index-method" aria-labelledby="index-method-title">
    <h2 id="index-method-title">How to read it</h2>
    <p>100 is the starting level for a game’s basket. A level of 110 is 10% above that starting point. The chart joins published points. A shaded span flags time without a published observation; it does not show observed prices between the endpoints.</p>
    <p id="index-series-source"></p><p id="index-method-text"></p><p id="index-coverage-rule"></p><p class="caption muted">Archive sampling can omit repeated flat prices. Even weeks with enough matches may give extra weight to printings whose guides changed.</p>
    <details class="index-details"><summary>Method, scope and limits</summary><dl id="index-method-details" class="index-definition"></dl></details>
    <p class="caption muted" id="index-source"></p>
    <a id="index-archive-link" href="https://github.com/novaoc/rarebox-price-history" rel="noreferrer" referrerpolicy="no-referrer">Rarebox price archive</a>
    </section>
    <section class="panel index-method" aria-labelledby="slab-index-title">
      <h2 id="slab-index-title">Pokémon slabs</h2>
      <p class="muted">Not enough dated grades for an index yet. Rarebox can look up a slab’s current estimate, but a market trend needs a public history of exact printings, graders, and grades. Raw-card prices are not used as a substitute.</p>
    </section>
  </article>
</template>

<script setup>
import { onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { mountMarketIndex } from '../features/marketIndexes/mountMarketIndex.js'

const market = ref(null)
const route = useRoute()
onMounted(() => mountMarketIndex(market.value, route.hash.slice(1)))
</script>

<style>
.market-index-page {
  --paper: var(--bg-card, var(--bg-secondary));
  --ink: var(--text-primary);
  --muted: var(--text-secondary);
  --line: var(--border);
  --inset: var(--bg-secondary);
  max-width: 960px;
  margin: 0 auto;
  padding: 16px 0 36px;
  [hidden] { display: none !important; }
  .panel { border: 1px solid var(--line); background: var(--paper); border-radius: 16px; padding: clamp(12px, 3vw, 22px); }
  .muted, .caption { color: var(--muted); }
  .caption { font-size: 0.8rem; }
  .eyebrow { color: var(--accent); font-size: .72rem; font-weight: 800; text-transform: uppercase; letter-spacing: .1em; margin-bottom: 6px; }
  h1 { font-size: clamp(1.9rem, 7vw, 3.6rem); line-height: 1.05; }
  .chart-header { display: flex; justify-content: space-between; flex-wrap: wrap; align-items: flex-start; gap: 10px; }
  .chip { background: var(--paper); color: var(--ink); border: 1px solid var(--line); border-radius: 10px; padding: 4px 10px; font-weight: 700; }
  .chip[aria-pressed=true] { background: var(--accent); color: var(--on-accent); }
  .basket-more { border: 1px solid var(--line); }
  .market-lead{margin-bottom:20px;max-width:63ch}.market-lead p:last-child{margin-top:12px}
  .market-games{display:flex;gap:7px;flex-wrap:wrap;margin:10px 0 16px}.market-games button,.index-periods button{min-height:44px}.market-games .is-selected{background:var(--accent);color:var(--on-accent);border-color:var(--accent)}
  .index-card{display:grid;gap:11px}.index-card .chart-header{border:0;background:transparent}.index-value{display:block;font-size:clamp(2.1rem,7vw,3.7rem);line-height:1.05;font-weight:850;letter-spacing:-.075em;font-variant-numeric:tabular-nums;margin-top:4px}.index-periods{display:flex;gap:5px}.index-periods .chip{padding-inline:8px}
  .index-plot{display:grid;grid-template-columns:4.5ch minmax(0,1fr);gap:8px;position:relative;background:var(--inset);padding:10px 11px;border:1px solid var(--line);border-radius:13px}
  .index-plot svg{width:100%;height:clamp(200px,38vw,310px);display:block;color:var(--accent);overflow:visible}.index-y{display:flex;flex-direction:column;justify-content:space-between;font-size:.72rem;color:var(--muted);font-variant-numeric:tabular-nums;text-align:right;line-height:1}
  .index-y span:first-child{transform:translateY(6px)}.index-y span:last-child{transform:translateY(-6px)}
  .index-x{display:flex;justify-content:space-between;column-gap:8px;padding-inline-start:calc(4.5ch + 19px);font-variant-numeric:tabular-nums;color:var(--muted);font-size:.8rem}
  #index-plot-empty{position:absolute;inset:0;display:grid;place-items:center;padding:12px;text-align:center}.index-notes{display:flex;flex-wrap:wrap;align-items:baseline;gap:3px 12px}
  .index-details{border-top:1px solid var(--line)}.index-details summary{cursor:pointer;font-weight:750;padding:10px 0;min-height:44px}.index-details ul{margin:6px 0;padding-left:20px;max-height:230px;overflow:auto}
  .index-table-wrap{max-height:220px;overflow:auto}.index-table-wrap table{width:100%;border-collapse:collapse;text-align:left;font-variant-numeric:tabular-nums}.index-table-wrap th,.index-table-wrap td{padding:6px 4px;border-bottom:1px solid var(--line)}.index-table-wrap th:not(:first-child),.index-table-wrap td:not(:first-child){text-align:right}
  .index-method{margin-top:14px}.index-method p{margin:7px 0}.index-method a{overflow-wrap:anywhere}
  @media(max-width:420px){.market-games button{padding-inline:8px}.index-plot{padding-inline:7px;gap:5px}.index-x{padding-inline-start:calc(4.5ch + 12px)}}
  
  .index-definition{display:grid;gap:4px;margin:4px 0 12px}.index-definition dt{font-weight:800}.index-definition dd{margin:0 0 7px;color:var(--muted)}
  
  .index-year-ticks{height:17px;position:relative;margin-inline-start:calc(4.5ch + 19px);margin-top:-5px;color:var(--muted);font-size:.7rem;font-variant-numeric:tabular-nums}.index-year-ticks span{position:absolute;transform:translateX(-50%)}
  @media(max-width:420px){.index-year-ticks{margin-inline-start:calc(4.5ch + 12px)}}
  
  #basket-find,#basket-set{display:block;width:100%;min-height:44px;margin-top:3px;font-size:16px}
  .basket-filters{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(0,1fr);gap:8px;margin:10px 0 5px}
  .basket-filters label{font-size:.82rem;font-weight:700}
  #index-basket-total{color:var(--muted);font-size:.8rem;margin-inline-start:6px}
  .index-details .basket-list{padding:0;max-height:none;overflow:visible;list-style:none}
  .basket-list li{padding:9px 2px;border-bottom:1px solid var(--line);overflow-wrap:anywhere}
  .basket-list strong,.basket-list small{display:block}
  .basket-list small{color:var(--muted);margin-top:2px}
  .basket-more{margin-top:9px}
  @media(max-width:350px){.basket-filters{grid-template-columns:1fr}}
}
</style>
