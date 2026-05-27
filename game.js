(function () {
  const VERSION = {
    number: '0.1.0',
    name: 'Eclipse Genesis',
    notes: [
      'Fondation du jeu web gacha jouable hors ligne.',
      '5 factions, 40 cartes, gacha avec pity et historique.',
      'Collection, fusion, deck builder, combat IA et boutique simulée.'
    ]
  };

  const STORAGE_KEYS = {
    collection: 'sg_collection',
    shards: 'sg_shards',
    crystals: 'sg_crystals',
    pity: 'sg_pity',
    decks: 'sg_decks',
    stats: 'sg_stats'
  };

  const RARITY_ORDER = ['common', 'uncommon', 'rare', 'epic', 'legendary'];
  const RARITY_LABELS = {
    common: 'Common',
    uncommon: 'Uncommon',
    rare: 'Rare',
    epic: 'Epic',
    legendary: 'Legendary'
  };
  const RARITY_RATES = [
    { rarity: 'common', rate: 0.55 },
    { rarity: 'uncommon', rate: 0.25 },
    { rarity: 'rare', rate: 0.12 },
    { rarity: 'epic', rate: 0.06 },
    { rarity: 'legendary', rate: 0.02 }
  ];
  const DUPLICATE_CRYSTALS = { common: 1, uncommon: 2, rare: 8, epic: 20, legendary: 50 };
  const FACTIONS = window.SG_FACTIONS || [];
  const CARDS = window.SG_CARDS || [];
  const CARDS_BY_ID = Object.fromEntries(CARDS.map((card) => [card.id, card]));

  const state = {
    currentScreen: 'menu',
    selectedCardId: null,
    collectionFilters: { faction: 'all', rarity: 'all', type: 'all' },
    deckFilters: { faction: 'all', rarity: 'all', type: 'all' },
    revealQueue: [],
    revealedCards: [],
    revealIndex: 0,
    revealTimer: null,
    revealFinalized: false,
    activeDeckIndex: 0,
    modalCardId: null,
    shopMessage: '',
    battle: null,
    data: loadData()
  };

  document.addEventListener('DOMContentLoaded', init);

  function init() {
    applyVersioning();
    ensureStarterCollection();
    buildShell();
    bindGlobalEvents();
    renderAll();
  }

  function loadData() {
    const decks = loadJSON(STORAGE_KEYS.decks, createDefaultDecks());
    return {
      collection: loadJSON(STORAGE_KEYS.collection, {}),
      shards: loadNumber(STORAGE_KEYS.shards, 1000),
      crystals: loadNumber(STORAGE_KEYS.crystals, 0),
      pity: loadNumber(STORAGE_KEYS.pity, 0),
      decks,
      stats: loadJSON(STORAGE_KEYS.stats, {
        pulls: 0,
        history: [],
        victories: { easy: 0, normal: 0 },
        defeats: 0,
        latestVersion: '',
        versionHistory: []
      })
    };
  }

  function loadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (error) {
      console.warn(`Impossible de lire ${key}`, error);
      return fallback;
    }
  }

  function loadNumber(key, fallback) {
    const value = Number(localStorage.getItem(key));
    return Number.isFinite(value) ? value : fallback;
  }

  function saveData() {
    localStorage.setItem(STORAGE_KEYS.collection, JSON.stringify(state.data.collection));
    localStorage.setItem(STORAGE_KEYS.shards, String(state.data.shards));
    localStorage.setItem(STORAGE_KEYS.crystals, String(state.data.crystals));
    localStorage.setItem(STORAGE_KEYS.pity, String(state.data.pity));
    localStorage.setItem(STORAGE_KEYS.decks, JSON.stringify(state.data.decks));
    localStorage.setItem(STORAGE_KEYS.stats, JSON.stringify(state.data.stats));
  }

  function createDefaultDecks() {
    return Array.from({ length: 5 }, (_, index) => ({
      name: `Deck ${index + 1}`,
      championId: null,
      cards: []
    }));
  }

  function applyVersioning() {
    const stats = state.data.stats;
    if (!Array.isArray(stats.versionHistory)) stats.versionHistory = [];
    if (stats.latestVersion !== VERSION.number) {
      stats.latestVersion = VERSION.number;
      stats.versionHistory.unshift({
        version: VERSION.number,
        name: VERSION.name,
        date: new Date().toISOString(),
        notes: VERSION.notes
      });
      stats.versionHistory = stats.versionHistory.slice(0, 8);
      saveData();
    }
  }

  function ensureStarterCollection() {
    const championIds = CARDS.filter((card) => card.type === 'champion').map((card) => card.id);
    championIds.forEach((id) => {
      if (!state.data.collection[id]) {
        state.data.collection[id] = { owned: 1, level: 1 };
      }
    });

    if (Object.keys(state.data.collection).length === championIds.length) {
      const starterIds = [
        'sol-squire', 'sol-lumenshot', 'thorn-mossling', 'thorn-briarwolf', 'ember-cinderimp',
        'ember-ashbrute', 'tide-foamling', 'veil-skelmage', 'tide-spearmaid', 'veil-gravecrow',
        'thorn-barkguard', 'sol-ward'
      ];
      starterIds.forEach((id) => grantCard(id, 1, false));
    }

    if (!state.data.decks.some((deck) => deck.cards.length || deck.championId)) {
      const defaultCards = [
        'sol-squire','sol-squire','sol-lumenshot','sol-lumenshot','sol-ward','sol-sanctify','sol-judicar','sol-heavenspear',
        'thorn-mossling','thorn-briarwolf','thorn-barkguard','thorn-verdanttouch','thorn-antlerseer','thorn-rootsnare',
        'ember-cinderimp','ember-ashbrute','ember-flamebind','ember-pyreguard','tide-foamling','tide-spearmaid','tide-mistveil',
        'veil-skelmage','veil-gravecrow','veil-soulleech'
      ];
      state.data.decks[0] = { name: 'Deck 1', championId: 'sol-aurelia', cards: defaultCards.slice(0, 24) };
    }
    saveData();
  }

  function grantCard(cardId, amount = 1, crystalsOnDuplicate = true) {
    const entry = state.data.collection[cardId] || { owned: 0, level: 1 };
    const hadAny = entry.owned > 0;
    entry.owned += amount;
    if (entry.level < 1) entry.level = 1;
    state.data.collection[cardId] = entry;
    if (hadAny && crystalsOnDuplicate) {
      state.data.crystals += DUPLICATE_CRYSTALS[CARDS_BY_ID[cardId].rarity] || 1;
    }
  }

  function buildShell() {
    const app = document.getElementById('app');
    app.innerHTML = `
      <div class="shell">
        <header class="topbar">
          <div>
            <div class="brand">Summoner Gacha</div>
            <div class="brand-sub">v${VERSION.number} — ${VERSION.name}</div>
          </div>
          <div class="resource-bar">
            <span>💎 Shards <strong id="shardsValue"></strong></span>
            <span>🔮 Soul Crystals <strong id="crystalsValue"></strong></span>
            <span>🔥 Pity <strong id="pityValue"></strong>/50</span>
          </div>
        </header>
        <nav class="nav-buttons">
          <button data-screen="menu">Menu</button>
          <button data-screen="gacha">Gacha</button>
          <button data-screen="collection">Collection</button>
          <button data-screen="deck">Deck Builder</button>
          <button data-screen="combat">Combat</button>
          <button data-screen="shop">Boutique</button>
        </nav>
        <main id="screenRoot"></main>
      </div>
      <div id="cardModal" class="modal hidden"></div>
    `;
  }

  function bindGlobalEvents() {
    document.body.addEventListener('click', handleClick);
    document.body.addEventListener('change', handleChange);
  }

  function handleClick(event) {
    const target = event.target.closest('[data-action], [data-screen], .card-entry, .board-cell, .hand-card, .unit-chip');
    if (!target) return;

    if (target.dataset.screen) {
      switchScreen(target.dataset.screen);
      return;
    }

    const action = target.dataset.action;
    if (!action) {
      if (target.classList.contains('card-entry')) openCardModal(target.dataset.cardId);
      if (target.classList.contains('board-cell')) handleBoardClick(target.dataset.cellId);
      if (target.classList.contains('hand-card')) handleHandCardClick(target.dataset.cardId);
      if (target.classList.contains('unit-chip')) handleUnitChipClick(target.dataset.unitId);
      return;
    }

    const actions = {
      pullOne: () => startPull(1),
      pullTen: () => startPull(10),
      revealAll: revealAllCards,
      closeModal: closeModal,
      fuseCard: () => fuseSelectedCard(target.dataset.cardId),
      redeemCrystals: redeemCrystals,
      selectDeck: () => { state.activeDeckIndex = Number(target.dataset.deckIndex); renderDeckBuilder(); },
      addDeckCard: () => addCardToDeck(target.dataset.cardId),
      removeDeckCard: () => removeCardFromDeck(target.dataset.cardId),
      chooseChampion: () => setDeckChampion(target.dataset.cardId),
      startBattle: () => startBattle(target.dataset.difficulty),
      endTurn: endPlayerTurn,
      buyPack: () => buyShards(target.dataset.pack),
      closeBattleResult: closeBattleResult,
      showScreen: () => switchScreen(target.dataset.targetScreen)
    };

    if (actions[action]) actions[action]();
  }

  function handleChange(event) {
    const target = event.target;
    if (target.matches('[data-filter-group]')) {
      state[target.dataset.filterGroup][target.name] = target.value;
      if (target.dataset.filterGroup === 'collectionFilters') renderCollection();
      if (target.dataset.filterGroup === 'deckFilters') renderDeckBuilder();
    }

    if (target.matches('[data-deck-name]')) {
      state.data.decks[state.activeDeckIndex].name = target.value.slice(0, 24) || `Deck ${state.activeDeckIndex + 1}`;
      saveData();
      renderDeckBuilder();
    }
  }

  function switchScreen(screen) {
    state.currentScreen = screen;
    renderAll();
  }

  function renderAll() {
    renderResources();
    renderCurrentScreen();
  }

  function renderResources() {
    document.getElementById('shardsValue').textContent = state.data.shards;
    document.getElementById('crystalsValue').textContent = state.data.crystals;
    document.getElementById('pityValue').textContent = state.data.pity;
    document.querySelectorAll('.nav-buttons button').forEach((button) => {
      button.classList.toggle('active', button.dataset.screen === state.currentScreen);
    });
  }

  function renderCurrentScreen() {
    const root = document.getElementById('screenRoot');
    const renderers = {
      menu: renderMenu,
      gacha: renderGacha,
      collection: renderCollection,
      deck: renderDeckBuilder,
      combat: renderCombatScreen,
      shop: renderShop
    };
    root.innerHTML = '';
    (renderers[state.currentScreen] || renderMenu)(root);
  }

  function renderMenu(root) {
    root.innerHTML = `
      <section class="screen menu-screen">
        <div class="hero-logo">
          <div class="logo-ring"></div>
          <h1>Summoner Gacha</h1>
          <p>Dark fantasy, invocations, decks et bastons tactiques. Le strict nécessaire pour perdre ta soirée.</p>
        </div>
        <div class="menu-grid">
          ${['gacha','collection','deck','combat','shop'].map((screen) => `
            <button class="menu-tile" data-screen="${screen}">
              <span>${screen === 'deck' ? 'Deck Builder' : screen.charAt(0).toUpperCase() + screen.slice(1)}</span>
            </button>`).join('')}
        </div>
        <div class="version-panel panel">
          <h3>Système de version nommé</h3>
          <p><strong>${VERSION.number}</strong> — ${VERSION.name}</p>
          <ul>${VERSION.notes.map((note) => `<li>${note}</li>`).join('')}</ul>
        </div>
      </section>
    `;
  }

  function renderGacha(root) {
    const history = state.data.stats.history || [];
    root.innerHTML = `
      <section class="screen two-columns">
        <div class="panel">
          <h2>Invocation</h2>
          <p>Simple : 100 shards • x10 : 900 shards avec Rare minimum garanti.</p>
          <div class="action-row">
            <button data-action="pullOne">Tirage simple</button>
            <button data-action="pullTen">Tirage x10</button>
            <button data-action="revealAll" class="ghost">Tout révéler</button>
          </div>
          <div id="gachaReveal" class="reveal-grid"></div>
        </div>
        <div class="panel">
          <h2>Historique</h2>
          <div class="history-list">
            ${history.length ? history.map((item) => `<div class="history-item"><span>${new Date(item.time).toLocaleString()}</span><strong>${item.count} tirage${item.count > 1 ? 's' : ''}</strong><em>${item.cards.join(', ')}</em></div>`).join('') : '<p>Aucun tirage.</p>'}
          </div>
          <div class="subpanel">
            <h3>Pity</h3>
            <p>Après 50 tirages sans Epic+, le prochain est garanti Epic minimum.</p>
          </div>
        </div>
      </section>
    `;
    if (state.revealedCards.length) renderRevealGrid();
  }

  function startPull(count) {
    const cost = count === 10 ? 900 : 100;
    if (state.data.shards < cost) {
      flashMessage('Pas assez de shards. La magie a un prix.');
      return;
    }
    state.data.shards -= cost;
    state.revealedCards = [];
    state.revealFinalized = false;
    state.revealQueue = Array.from({ length: count }, (_, index) => drawCard({ guaranteeRare: count === 10 && index === count - 1 }));
    state.revealIndex = 0;
    renderGacha(document.getElementById('screenRoot'));
    revealNextCard();
    saveData();
    renderResources();
  }

  // Gère les taux, la pity et la garantie Rare du multi.
  function drawCard(options = {}) {
    const pityTriggered = state.data.pity >= 50;
    const pool = CARDS.filter((card) => {
      if (options.guaranteeRare && !['rare', 'epic', 'legendary'].includes(card.rarity)) return false;
      if (pityTriggered && !['epic', 'legendary'].includes(card.rarity)) return false;
      return true;
    });

    let rarity = rollRarity(options.guaranteeRare, pityTriggered);
    let candidates = pool.filter((card) => card.rarity === rarity);
    if (!candidates.length) candidates = pool;
    const card = candidates[Math.floor(Math.random() * candidates.length)];
    grantCard(card.id);
    state.data.stats.pulls += 1;
    state.data.pity = ['epic', 'legendary'].includes(card.rarity) ? 0 : state.data.pity + 1;
    return card;
  }

  function rollRarity(guaranteeRare, pityTriggered) {
    if (pityTriggered) return Math.random() < 0.75 ? 'epic' : 'legendary';
    const rates = RARITY_RATES.filter(({ rarity }) => !guaranteeRare || !['common', 'uncommon'].includes(rarity));
    const total = rates.reduce((sum, item) => sum + item.rate, 0);
    let roll = Math.random() * total;
    for (const item of rates) {
      roll -= item.rate;
      if (roll <= 0) return item.rarity;
    }
    return rates[rates.length - 1].rarity;
  }

  function revealNextCard() {
    clearTimeout(state.revealTimer);
    if (state.revealIndex >= state.revealQueue.length) {
      finalizePullHistory();
      return;
    }
    const card = state.revealQueue[state.revealIndex];
    state.revealedCards.push(card);
    state.revealIndex += 1;
    renderRevealGrid();
    state.revealTimer = setTimeout(revealNextCard, 550);
  }

  function revealAllCards() {
    if (!state.revealQueue.length) return;
    clearTimeout(state.revealTimer);
    state.revealedCards = state.revealQueue.slice();
    state.revealIndex = state.revealQueue.length;
    renderRevealGrid();
    finalizePullHistory();
  }

  function finalizePullHistory() {
    if (!state.revealedCards.length || state.revealFinalized) return;
    state.revealFinalized = true;
    const entry = {
      time: Date.now(),
      count: state.revealedCards.length,
      cards: state.revealedCards.map((card) => card.name)
    };
    const history = state.data.stats.history || [];
    history.unshift(entry);
    state.data.stats.history = history.slice(0, 20);
    saveData();
    renderResources();
  }

  function renderRevealGrid() {
    const container = document.getElementById('gachaReveal');
    if (!container) return;
    container.innerHTML = state.revealedCards.map((card, index) => `
      <div class="reveal-card rarity-${card.rarity}" style="animation-delay:${index * 0.05}s">
        <div class="reveal-inner">
          <div class="reveal-front">✦</div>
          <div class="reveal-back">
            <span class="art">${card.art}</span>
            <strong>${card.name}</strong>
            <em>${RARITY_LABELS[card.rarity]}</em>
          </div>
        </div>
      </div>
    `).join('');
  }

  function renderCollection(root) {
    const mount = root || document.getElementById('screenRoot');
    const filtered = getFilteredCards(state.collectionFilters).filter((card) => (state.data.collection[card.id]?.owned || 0) > 0);
    mount.innerHTML = `
      <section class="screen two-columns collection-layout">
        <div class="panel wide">
          <div class="section-head">
            <h2>Collection</h2>
            ${renderFilters('collectionFilters', state.collectionFilters)}
          </div>
          <div class="collection-progress">
            ${FACTIONS.map((faction) => {
              const cards = CARDS.filter((card) => card.faction === faction.id);
              const owned = cards.filter((card) => (state.data.collection[card.id]?.owned || 0) > 0).length;
              return `<div class="progress-chip" style="--accent:${faction.accent}">${faction.name} ${owned}/${cards.length}</div>`;
            }).join('')}
          </div>
          <div class="card-grid">
            ${filtered.length ? filtered.map(renderCardEntry).join('') : '<p>Aucune carte avec ces filtres.</p>'}
          </div>
        </div>
        <div class="panel side-panel">
          <h2>Détails</h2>
          ${renderSelectedCardDetails()}
        </div>
      </section>
    `;
  }

  function renderCardEntry(card) {
    const entry = state.data.collection[card.id] || { owned: 0, level: 1 };
    const faction = getFaction(card.faction);
    return `
      <button class="card-entry rarity-${card.rarity}" data-card-id="${card.id}" style="--faction:${faction.accent}">
        <span class="card-art">${card.art}</span>
        <span class="card-name">${card.name}</span>
        <span class="card-meta">${faction.name} • ${RARITY_LABELS[card.rarity]}</span>
        <span class="card-owned">x${entry.owned} • Nv.${entry.level || 1}</span>
      </button>
    `;
  }

  function renderSelectedCardDetails() {
    const selectedId = state.selectedCardId || getFirstOwnedCardId();
    if (!selectedId) return '<p>Tu n’as encore rien. Va claquer des shards.</p>';
    state.selectedCardId = selectedId;
    const card = CARDS_BY_ID[selectedId];
    const entry = state.data.collection[selectedId] || { owned: 0, level: 1 };
    const stats = getScaledStats(card, entry.level || 1);
    return `
      <div class="detail-card rarity-${card.rarity}">
        <div class="detail-head"><span class="detail-art">${card.art}</span><div><h3>${card.name}</h3><p>${RARITY_LABELS[card.rarity]} • ${card.type}</p></div></div>
        <p>${card.lore}</p>
        <div class="stats-grid">
          <span>Coût <strong>${card.cost}</strong></span>
          <span>ATK <strong>${stats.attack}</strong></span>
          <span>DEF <strong>${stats.defense}</strong></span>
          <span>HP <strong>${stats.hp}</strong></span>
          <span>SPD <strong>${stats.speed}</strong></span>
          <span>Niveau <strong>${entry.level || 1}</strong></span>
        </div>
        <p><strong>Capacité :</strong> ${card.ability}</p>
        <p><strong>Possédé :</strong> ${entry.owned}</p>
        <button data-action="fuseCard" data-card-id="${card.id}" ${entry.owned >= 3 ? '' : 'disabled'}>Fusionner 3 copies</button>
      </div>
    `;
  }

  function getFirstOwnedCardId() {
    return CARDS.find((card) => (state.data.collection[card.id]?.owned || 0) > 0)?.id || null;
  }

  function openCardModal(cardId) {
    state.selectedCardId = cardId;
    renderCollection();
    const card = CARDS_BY_ID[cardId];
    const entry = state.data.collection[cardId] || { owned: 0, level: 1 };
    const modal = document.getElementById('cardModal');
    modal.className = 'modal';
    modal.innerHTML = `
      <div class="modal-content detail-card rarity-${card.rarity}">
        <button class="modal-close" data-action="closeModal">×</button>
        <h3>${card.art} ${card.name}</h3>
        <p>${card.lore}</p>
        <p><strong>Faction :</strong> ${getFaction(card.faction).name}</p>
        <p><strong>Capacité :</strong> ${card.ability}</p>
        <p><strong>Possédé :</strong> ${entry.owned} • Niveau ${entry.level || 1}</p>
      </div>
    `;
  }

  function closeModal() {
    const modal = document.getElementById('cardModal');
    modal.className = 'modal hidden';
    modal.innerHTML = '';
  }

  function fuseSelectedCard(cardId) {
    const entry = state.data.collection[cardId];
    if (!entry || entry.owned < 3) return;
    entry.owned -= 3;
    entry.level = (entry.level || 1) + 1;
    saveData();
    renderCollection();
    renderResources();
  }

  function redeemCrystals() {
    if (state.data.crystals < 50) {
      flashMessage('Il faut 50 Soul Crystals. Le chaos n’est pas soldé.');
      return;
    }
    const pool = CARDS.filter((card) => ['rare', 'epic', 'legendary'].includes(card.rarity));
    const card = pool[Math.floor(Math.random() * pool.length)];
    state.data.crystals -= 50;
    grantCard(card.id);
    state.revealedCards = [card];
    state.revealQueue = [card];
    state.revealIndex = 1;
    state.revealFinalized = true;
    saveData();
    switchScreen('gacha');
    renderResources();
    renderRevealGrid();
  }

  function renderDeckBuilder(root) {
    const mount = root || document.getElementById('screenRoot');
    const deck = state.data.decks[state.activeDeckIndex];
    const filtered = getFilteredCards(state.deckFilters).filter((card) => (state.data.collection[card.id]?.owned || 0) > 0);
    const validation = validateDeck(deck);
    mount.innerHTML = `
      <section class="screen deck-layout">
        <div class="panel deck-sidebar">
          <h2>Decks sauvegardés</h2>
          <div class="deck-tabs">
            ${state.data.decks.map((item, index) => `<button data-action="selectDeck" data-deck-index="${index}" class="${index === state.activeDeckIndex ? 'active' : ''}">${item.name}</button>`).join('')}
          </div>
          <label>Nom du deck <input data-deck-name value="${escapeHtml(deck.name)}" maxlength="24"></label>
          <div class="subpanel">
            <h3>Validation</h3>
            <ul class="validation-list ${validation.errors.length ? 'has-errors' : 'ok'}">
              ${validation.errors.length ? validation.errors.map((error) => `<li>${error}</li>`).join('') : '<li>Deck valide.</li>'}
            </ul>
            <p><strong>Champion :</strong> ${deck.championId ? CARDS_BY_ID[deck.championId].name : 'Aucun'}</p>
            <p><strong>Cartes :</strong> ${deck.cards.length}/24</p>
            <p><strong>Puissance estimée :</strong> ${estimateDeckPower(deck)}</p>
          </div>
        </div>
        <div class="panel">
          <div class="section-head">
            <h2>Collection jouable</h2>
            ${renderFilters('deckFilters', state.deckFilters)}
          </div>
          <div class="card-grid deck-grid">
            ${filtered.map((card) => renderDeckCardEntry(card, deck)).join('')}
          </div>
        </div>
        <div class="panel deck-current">
          <h2>Deck actuel</h2>
          <div class="champion-slot ${deck.championId ? '' : 'empty'}">
            <h3>Champion obligatoire</h3>
            ${deck.championId ? renderDeckCurrentCard(CARDS_BY_ID[deck.championId], true) : '<p>Sélectionne un champion.</p>'}
          </div>
          <div class="current-deck-list">
            ${deck.cards.map((cardId) => renderDeckCurrentCard(CARDS_BY_ID[cardId], false)).join('') || '<p>Ajoute 24 cartes.</p>'}
          </div>
        </div>
      </section>
    `;
  }

  function renderDeckCardEntry(card, deck) {
    const owned = state.data.collection[card.id]?.owned || 0;
    const currentCopies = deck.cards.filter((cardId) => cardId === card.id).length + (deck.championId === card.id ? 1 : 0);
    const maxCopies = card.rarity === 'legendary' ? 1 : 3;
    const canAddChampion = card.type === 'champion' && deck.championId !== card.id;
    const canAddCard = card.type !== 'champion' && deck.cards.length < 24 && currentCopies < maxCopies && currentCopies < owned;
    const action = card.type === 'champion' ? 'chooseChampion' : 'addDeckCard';
    const disabled = card.type === 'champion' ? !canAddChampion : !canAddCard;
    return `
      <div class="card-entry rarity-${card.rarity}" data-card-id="${card.id}">
        <span class="card-art">${card.art}</span>
        <span class="card-name">${card.name}</span>
        <span class="card-meta">${RARITY_LABELS[card.rarity]} • x${owned}</span>
        <button data-action="${action}" data-card-id="${card.id}" ${disabled ? 'disabled' : ''}>${card.type === 'champion' ? 'Définir champion' : 'Ajouter'}</button>
      </div>
    `;
  }

  function renderDeckCurrentCard(card, isChampion) {
    return `
      <div class="current-card rarity-${card.rarity}">
        <span>${card.art} ${card.name}</span>
        <button data-action="${isChampion ? 'chooseChampion' : 'removeDeckCard'}" data-card-id="${card.id}">${isChampion ? 'Remplacer' : 'Retirer'}</button>
      </div>
    `;
  }

  function addCardToDeck(cardId) {
    const deck = state.data.decks[state.activeDeckIndex];
    const validationBefore = validateDeck(deck);
    if (validationBefore.errors.length && deck.cards.length >= 24) return;
    deck.cards.push(cardId);
    saveData();
    renderDeckBuilder();
  }

  function removeCardFromDeck(cardId) {
    const deck = state.data.decks[state.activeDeckIndex];
    const index = deck.cards.lastIndexOf(cardId);
    if (index >= 0) deck.cards.splice(index, 1);
    saveData();
    renderDeckBuilder();
  }

  function setDeckChampion(cardId) {
    const deck = state.data.decks[state.activeDeckIndex];
    deck.championId = cardId;
    saveData();
    renderDeckBuilder();
  }

  function validateDeck(deck) {
    const errors = [];
    if (!deck.championId) errors.push('Un champion est obligatoire.');
    if (deck.cards.length !== 24) errors.push('Le deck doit contenir exactement 24 cartes.');

    const counts = {};
    [...deck.cards, deck.championId].filter(Boolean).forEach((cardId) => {
      counts[cardId] = (counts[cardId] || 0) + 1;
    });

    Object.entries(counts).forEach(([cardId, count]) => {
      const card = CARDS_BY_ID[cardId];
      const owned = state.data.collection[cardId]?.owned || 0;
      const maxAllowed = card.rarity === 'legendary' ? 1 : 3;
      if (count > maxAllowed) errors.push(`${card.name} dépasse la limite (${maxAllowed}).`);
      if (count > owned) errors.push(`${card.name} dépasse tes copies possédées.`);
      if (card.type === 'champion' && count > 1) errors.push(`Un seul champion : ${card.name} est en trop.`);
    });

    return { errors };
  }

  function estimateDeckPower(deck) {
    return [...deck.cards, deck.championId]
      .filter(Boolean)
      .map((id) => {
        const card = CARDS_BY_ID[id];
        const level = state.data.collection[id]?.level || 1;
        return card.cost + card.attack + card.defense + card.hp / 2 + level * 2 + RARITY_ORDER.indexOf(card.rarity) * 3;
      })
      .reduce((sum, value) => sum + value, 0)
      .toFixed(0);
  }

  function renderCombatScreen(root) {
    const mount = root || document.getElementById('screenRoot');
    if (!state.battle) {
      const validDecks = state.data.decks.filter((deck) => !validateDeck(deck).errors.length);
      mount.innerHTML = `
        <section class="screen combat-start">
          <div class="panel">
            <h2>Combat tactique</h2>
            <p>Plateau 5x8, champion adverse à 20 HP. Tu le tues, tu gagnes. Révolutionnaire.</p>
            <p><strong>Decks valides :</strong> ${validDecks.length}</p>
            <div class="action-row">
              <button data-action="startBattle" data-difficulty="easy" ${validDecks.length ? '' : 'disabled'}>Lancer Easy</button>
              <button data-action="startBattle" data-difficulty="normal" ${validDecks.length ? '' : 'disabled'}>Lancer Normal</button>
            </div>
            <div class="subpanel">
              <h3>Récompenses</h3>
              <p>Easy : +50 shards / +5 crystals</p>
              <p>Normal : +120 shards / +15 crystals</p>
              <p>Défaite : +20 shards / +2 crystals</p>
            </div>
          </div>
        </section>
      `;
      return;
    }

    const battle = state.battle;
    mount.innerHTML = `
      <section class="screen combat-layout">
        <div class="panel combat-hud">
          <div class="hud-line"><span>HP Champion ennemi</span><strong>${battle.enemyChampion.currentHp}/20</strong></div>
          <div class="hud-line"><span>Tour</span><strong>${battle.turn}</strong></div>
          <div class="hud-line"><span>Mana</span><strong>${battle.playerMana}/10</strong></div>
          <div class="hud-line"><span>HP Champion allié</span><strong>${battle.playerChampion.currentHp}/20</strong></div>
          <button data-action="endTurn">Fin de tour</button>
          <p class="phase-note">${battle.message}</p>
        </div>
        <div class="panel board-panel">
          <div class="board-grid">${renderBoardCells(battle)}</div>
          <div class="hand-row">${renderHand(battle)}</div>
        </div>
        <div class="panel combat-log">
          <h2>Log</h2>
          <div class="log-list">${battle.log.slice(-12).reverse().map((line) => `<p>${line}</p>`).join('')}</div>
        </div>
      </section>
      ${battle.result ? `<div class="battle-result"><div class="panel"><h2>${battle.result.title}</h2><p>${battle.result.text}</p><button data-action="closeBattleResult">Retour</button></div></div>` : ''}
    `;
  }

  // Prépare un combat complet persistant en mémoire runtime à partir d’un deck valide.
  function startBattle(difficulty) {
    const deck = state.data.decks.find((item) => !validateDeck(item).errors.length);
    if (!deck) return;
    const playerChampionCard = CARDS_BY_ID[deck.championId];
    const enemyChampionCard = CARDS_BY_ID[difficulty === 'easy' ? 'veil-morvessa' : 'ember-azrakk'];
    const enemyDeckPool = CARDS.filter((card) => card.type !== 'champion' && (difficulty === 'easy' ? card.faction === 'veilborn' : card.faction === 'emberclan'));

    state.battle = {
      difficulty,
      turn: 1,
      playerMana: 3,
      enemyMana: 3,
      board: createBoard(),
      hand: shuffle(deck.cards.slice()).slice(0, 5),
      drawPile: shuffle(deck.cards.slice()).slice(5),
      enemyHand: shuffle(enemyDeckPool.map((card) => card.id)).slice(0, 5),
      enemyDrawPile: shuffle(enemyDeckPool.map((card) => card.id)).slice(5),
      units: {},
      selectedUnitId: null,
      selectedHandCardId: null,
      spellUsed: false,
      log: ['Le combat commence.'],
      message: 'Invoque, bouge, frappe. Puis seulement, si tu veux, regrette.',
      result: null,
      playerChampion: spawnChampion(playerChampionCard, 'player', '0-2'),
      enemyChampion: spawnChampion(enemyChampionCard, 'enemy', '7-2')
    };

    placeUnit(state.battle.playerChampion, '0-2');
    placeUnit(state.battle.enemyChampion, '7-2');
    switchScreen('combat');
  }

  function createBoard() {
    return Array.from({ length: 5 }, () => Array.from({ length: 8 }, () => null));
  }

  function spawnChampion(card, owner, cellId) {
    return createUnitInstance(card, owner, cellId, true);
  }

  function createUnitInstance(card, owner, cellId, isChampion = false) {
    const level = state.data.collection[card.id]?.level || 1;
    const stats = getScaledStats(card, level);
    return {
      uid: `${owner}-${card.id}-${Math.random().toString(36).slice(2, 8)}`,
      cardId: card.id,
      owner,
      cellId,
      attack: stats.attack,
      defense: stats.defense,
      hp: stats.hp,
      currentHp: isChampion ? 20 : stats.hp,
      speed: Math.max(1, stats.speed),
      moved: false,
      attacked: false,
      isChampion,
      evade: false,
      immobilized: false
    };
  }

  function placeUnit(unit, cellId) {
    const battle = state.battle;
    const { x, y } = parseCellId(cellId);
    battle.board[y][x] = unit.uid;
    unit.cellId = cellId;
    battle.units[unit.uid] = unit;
  }

  function renderBoardCells(battle) {
    const html = [];
    for (let y = 0; y < 5; y += 1) {
      for (let x = 0; x < 8; x += 1) {
        const cellId = `${x}-${y}`;
        const unitId = battle.board[y][x];
        const unit = unitId ? battle.units[unitId] : null;
        const visible = isCellVisible(cellId);
        const card = unit ? CARDS_BY_ID[unit.cardId] : null;
        html.push(`
          <button class="board-cell ${unit ? unit.owner : 'empty'} ${battle.selectedUnitId === unitId ? 'selected' : ''} ${!visible && unit?.owner === 'enemy' ? 'fogged' : ''}" data-cell-id="${cellId}">
            <span>${unit ? (visible || unit.owner === 'player' ? card.art : '❔') : ''}</span>
            <small>${unit ? (visible || unit.owner === 'player' ? unit.currentHp : '') : cellId}</small>
          </button>
        `);
      }
    }
    return html.join('');
  }

  function renderHand(battle) {
    return battle.hand.map((cardId) => {
      const card = CARDS_BY_ID[cardId];
      return `<button class="hand-card rarity-${card.rarity} ${battle.selectedHandCardId === cardId ? 'selected' : ''}" data-card-id="${cardId}"><span>${card.art}</span><strong>${card.name}</strong><em>${card.cost} mana</em></button>`;
    }).join('') || '<p>Plus de cartes en main.</p>';
  }

  function handleHandCardClick(cardId) {
    if (!state.battle || state.battle.result) return;
    state.battle.selectedHandCardId = state.battle.selectedHandCardId === cardId ? null : cardId;
    state.battle.selectedUnitId = null;
    state.battle.message = 'Sélectionne une case d’invocation libre ou une cible de sort.';
    renderCombatScreen();
  }

  function handleUnitChipClick() {}

  function handleBoardClick(cellId) {
    const battle = state.battle;
    if (!battle || battle.result) return;
    const { x, y } = parseCellId(cellId);
    const unitId = battle.board[y][x];
    const clickedUnit = unitId ? battle.units[unitId] : null;

    if (battle.selectedHandCardId) {
      playCardFromHand(cellId, clickedUnit);
      return;
    }

    if (clickedUnit && clickedUnit.owner === 'player') {
      battle.selectedUnitId = clickedUnit.uid;
      battle.message = `${CARDS_BY_ID[clickedUnit.cardId].name} sélectionné.`;
      renderCombatScreen();
      return;
    }

    if (battle.selectedUnitId) {
      const activeUnit = battle.units[battle.selectedUnitId];
      if (!activeUnit) return;
      if (!clickedUnit) moveUnit(activeUnit, cellId);
      else if (clickedUnit.owner === 'enemy') attackUnit(activeUnit, clickedUnit);
    }
  }

  function playCardFromHand(cellId, targetUnit) {
    const battle = state.battle;
    const card = CARDS_BY_ID[battle.selectedHandCardId];
    if (!card || battle.playerMana < card.cost) {
      battle.message = 'Mana insuffisant.';
      renderCombatScreen();
      return;
    }

    if (card.type === 'spell') {
      if (battle.spellUsed) {
        battle.message = 'Un seul sort par tour.';
        renderCombatScreen();
        return;
      }
      castSpell(card, targetUnit, 'player');
      battle.spellUsed = true;
      consumeHandCard(card.id);
      battle.playerMana -= card.cost;
      renderCombatScreen();
      checkBattleEnd();
      return;
    }

    if (!isPlayerSummonCell(cellId) || targetUnit) {
      battle.message = 'Invocation uniquement sur tes 2 premières colonnes libres.';
      renderCombatScreen();
      return;
    }

    const unit = createUnitInstance(card, 'player', cellId, false);
    placeUnit(unit, cellId);
    battle.playerMana -= card.cost;
    consumeHandCard(card.id);
    battle.log.push(`Tu invoques ${card.name}.`);
    battle.message = `${card.name} invoqué.`;
    applyOnSummon(unit);
    drawIfPossible('player');
    renderCombatScreen();
  }

  function consumeHandCard(cardId) {
    const battle = state.battle;
    const index = battle.hand.indexOf(cardId);
    if (index >= 0) battle.hand.splice(index, 1);
    battle.selectedHandCardId = null;
  }

  function moveUnit(unit, destinationCellId) {
    if (unit.moved || unit.immobilized) {
      state.battle.message = unit.immobilized ? 'Cette unité est immobilisée.' : 'Déjà déplacée.';
      renderCombatScreen();
      return;
    }
    const distance = getDistance(unit.cellId, destinationCellId);
    if (distance > unit.speed) {
      state.battle.message = 'Destination hors portée.';
      renderCombatScreen();
      return;
    }
    const battle = state.battle;
    const from = parseCellId(unit.cellId);
    const to = parseCellId(destinationCellId);
    battle.board[from.y][from.x] = null;
    battle.board[to.y][to.x] = unit.uid;
    unit.cellId = destinationCellId;
    unit.moved = true;
    battle.message = `${CARDS_BY_ID[unit.cardId].name} se déplace.`;
    renderCombatScreen();
  }

  function attackUnit(attacker, defender) {
    if (attacker.attacked) {
      state.battle.message = 'Cette unité a déjà attaqué.';
      renderCombatScreen();
      return;
    }
    const range = getAttackRange(attacker);
    if (getDistance(attacker.cellId, defender.cellId) > range) {
      state.battle.message = 'Cible hors portée.';
      renderCombatScreen();
      return;
    }

    const damage = Math.max(1, attacker.attack - defender.defense + (Math.random() < 0.15 ? 1 : 0));
    applyDamage(defender, damage, attacker);
    attacker.attacked = true;
    state.battle.log.push(`${CARDS_BY_ID[attacker.cardId].name} attaque ${CARDS_BY_ID[defender.cardId].name} pour ${damage}.`);
    state.battle.message = 'Attaque résolue.';
    checkBattleEnd();
    renderCombatScreen();
  }

  // Applique dégâts, boucliers simples et mort d’unité/champion.
  function applyDamage(defender, damage, attacker) {
    if (defender.evade) {
      defender.evade = false;
      state.battle.log.push(`${CARDS_BY_ID[defender.cardId].name} esquive l’attaque.`);
      return;
    }
    defender.currentHp -= damage;
    if (defender.currentHp <= 0) {
      killUnit(defender, attacker);
    }
  }

  function killUnit(unit, killer) {
    const battle = state.battle;
    const { x, y } = parseCellId(unit.cellId);
    battle.board[y][x] = null;
    delete battle.units[unit.uid];
    battle.log.push(`${CARDS_BY_ID[unit.cardId].name} est détruit.`);
    if (unit.isChampion) {
      battle.result = unit.owner === 'enemy' ? battleRewards(true) : battleRewards(false);
    }
    if (killer && CARDS_BY_ID[killer.cardId].id === 'veil-necrolord') killer.currentHp += 1;
  }

  function endPlayerTurn() {
    const battle = state.battle;
    if (!battle || battle.result) return;
    battle.selectedUnitId = null;
    battle.selectedHandCardId = null;
    battle.message = 'Tour ennemi...';
    renderCombatScreen();
    setTimeout(runEnemyTurn, 500);
  }

  function runEnemyTurn() {
    const battle = state.battle;
    resetUnitsForTurn('enemy');
    battle.enemyMana = Math.min(10, battle.enemyMana + 3);
    enemySummonPhase();
    enemyActionPhase();
    drawIfPossible('enemy');
    battle.turn += 1;
    battle.playerMana = Math.min(10, battle.playerMana + 3);
    battle.spellUsed = false;
    resetUnitsForTurn('player');
    battle.message = 'À toi.';
    checkBattleEnd();
    renderCombatScreen();
  }

  function enemySummonPhase() {
    const battle = state.battle;
    const hand = battle.enemyHand.slice();
    for (const cardId of hand) {
      const card = CARDS_BY_ID[cardId];
      if (card.cost > battle.enemyMana) continue;
      if (card.type === 'spell') {
        if (battle.difficulty === 'normal') {
          castSpell(card, state.battle.playerChampion, 'enemy');
          battle.enemyMana -= card.cost;
          removeEnemyHandCard(cardId);
          battle.log.push(`L’IA lance ${card.name}.`);
        }
        continue;
      }
      const summonCell = findEnemySummonCell();
      if (!summonCell) break;
      const unit = createUnitInstance(card, 'enemy', summonCell, false);
      placeUnit(unit, summonCell);
      applyOnSummon(unit);
      battle.enemyMana -= card.cost;
      removeEnemyHandCard(cardId);
      battle.log.push(`L’IA invoque ${card.name}.`);
      if (battle.difficulty === 'easy') break;
    }
  }

  function enemyActionPhase() {
    const battle = state.battle;
    const enemyUnits = Object.values(battle.units).filter((unit) => unit.owner === 'enemy');
    enemyUnits.forEach((unit) => {
      if (battle.result) return;
      const target = chooseEnemyTarget(unit);
      if (!target) return;
      const distance = getDistance(unit.cellId, target.cellId);
      if (distance > getAttackRange(unit)) {
        moveEnemyToward(unit, target.cellId);
      }
      if (battle.units[unit.uid] && battle.units[target.uid] && getDistance(unit.cellId, target.cellId) <= getAttackRange(unit) && !unit.attacked) {
        attackUnit(unit, target);
      }
    });
  }

  function chooseEnemyTarget(unit) {
    const candidates = Object.values(state.battle.units).filter((target) => target.owner === 'player');
    if (!candidates.length) return null;
    if (state.battle.difficulty === 'easy') return candidates[Math.floor(Math.random() * candidates.length)];
    return candidates.sort((a, b) => {
      const aScore = (a.isChampion ? -5 : 0) + getDistance(unit.cellId, a.cellId);
      const bScore = (b.isChampion ? -5 : 0) + getDistance(unit.cellId, b.cellId);
      return aScore - bScore;
    })[0];
  }

  function moveEnemyToward(unit, targetCellId) {
    if (unit.moved || unit.immobilized) return;
    const current = parseCellId(unit.cellId);
    const target = parseCellId(targetCellId);
    const options = getNeighbors(unit.cellId)
      .filter((cellId) => isCellEmpty(cellId))
      .sort((a, b) => getDistance(a, targetCellId) - getDistance(b, targetCellId));
    const best = options[0];
    if (!best) return;
    const { x, y } = parseCellId(best);
    state.battle.board[current.y][current.x] = null;
    state.battle.board[y][x] = unit.uid;
    unit.cellId = best;
    unit.moved = true;
  }

  function castSpell(card, targetUnit, owner) {
    const battle = state.battle;
    const enemyChampion = owner === 'player' ? battle.enemyChampion : battle.playerChampion;
    const allyChampion = owner === 'player' ? battle.playerChampion : battle.enemyChampion;
    const target = targetUnit || enemyChampion;
    const effects = {
      'veil-soulleech': () => { applyDamage(target, 2, allyChampion); allyChampion.currentHp = Math.min(20, allyChampion.currentHp + 2); },
      'veil-nightmass': () => { applyTeamBuff(owner, 'attack', 1); summonToken(owner, owner === 'player' ? findPlayerSummonCell() : findEnemySummonCell()); },
      'sol-sanctify': () => { const healTarget = targetUnit && targetUnit.owner === owner ? targetUnit : allyChampion; healTarget.currentHp = Math.min(healTarget.isChampion ? 20 : healTarget.hp, healTarget.currentHp + 4); },
      'sol-heavenspear': () => { applyDamage(target, 4, allyChampion); target.immobilized = true; },
      'thorn-verdanttouch': () => { const healTarget = targetUnit && targetUnit.owner === owner ? targetUnit : allyChampion; healTarget.currentHp = Math.min(healTarget.isChampion ? 20 : healTarget.hp, healTarget.currentHp + 3); healTarget.speed += 1; },
      'thorn-rootsnare': () => { applyDamage(target, 3, allyChampion); target.immobilized = true; },
      'ember-flamebind': () => { applyDamage(target, 2, allyChampion); target.speed = Math.max(1, target.speed - 1); },
      'ember-ragnarok': () => { getNeighbors(target.cellId).forEach((cellId) => { const unit = getUnitAt(cellId); if (unit) applyDamage(unit, 3, allyChampion); }); },
      'tide-mistveil': () => { const unit = targetUnit && targetUnit.owner === owner ? targetUnit : allyChampion; unit.evade = true; },
      'tide-riptide': () => { applyDamage(target, 3, allyChampion); pushUnit(target, owner === 'player' ? 1 : -1); }
    };
    if (effects[card.id]) effects[card.id]();
    battle.log.push(`${owner === 'player' ? 'Tu lances' : 'L’IA lance'} ${card.name}.`);
  }

  function applyOnSummon(unit) {
    const cardId = unit.cardId;
    const battle = state.battle;
    if (cardId === 'sol-seraph') {
      getNeighbors(unit.cellId).forEach((cellId) => {
        const ally = getUnitAt(cellId);
        if (ally && ally.owner === unit.owner) ally.currentHp = Math.min(ally.hp + 2, ally.currentHp + 2);
      });
    }
    if (cardId === 'ember-infernal') {
      getNeighbors(unit.cellId).forEach((cellId) => {
        const enemy = getUnitAt(cellId);
        if (enemy && enemy.owner !== unit.owner) applyDamage(enemy, 1, unit);
      });
    }
    if (cardId === 'thorn-antlerseer') drawIfPossible(unit.owner);
    if (cardId === 'veil-skelmage' && battle.log.some((line) => line.includes('est détruit'))) unit.attack += 1;
  }

  function applyTeamBuff(owner, stat, amount) {
    Object.values(state.battle.units).filter((unit) => unit.owner === owner).forEach((unit) => {
      unit[stat] += amount;
    });
  }

  function summonToken(owner, cellId) {
    if (!cellId) return;
    const unit = {
      uid: `${owner}-token-${Math.random().toString(36).slice(2, 8)}`,
      cardId: 'veil-gravecrow',
      owner,
      cellId,
      attack: 1,
      defense: 0,
      hp: 1,
      currentHp: 1,
      speed: 2,
      moved: false,
      attacked: false,
      isChampion: false,
      evade: false,
      immobilized: false
    };
    placeUnit(unit, cellId);
  }

  function pushUnit(unit, direction) {
    const { x, y } = parseCellId(unit.cellId);
    const nextX = x + direction;
    if (nextX < 0 || nextX > 7) return;
    const newCell = `${nextX}-${y}`;
    if (!isCellEmpty(newCell)) return;
    state.battle.board[y][x] = null;
    state.battle.board[y][nextX] = unit.uid;
    unit.cellId = newCell;
  }

  function resetUnitsForTurn(owner) {
    Object.values(state.battle.units).filter((unit) => unit.owner === owner).forEach((unit) => {
      unit.moved = false;
      unit.attacked = false;
      unit.immobilized = false;
      const card = CARDS_BY_ID[unit.cardId];
      const level = state.data.collection[unit.cardId]?.level || 1;
      unit.speed = getScaledStats(card, level).speed || 1;
    });
  }

  function drawIfPossible(owner) {
    const battle = state.battle;
    if (owner === 'player' && battle.drawPile.length) battle.hand.push(battle.drawPile.shift());
    if (owner === 'enemy' && battle.enemyDrawPile.length) battle.enemyHand.push(battle.enemyDrawPile.shift());
  }

  function removeEnemyHandCard(cardId) {
    const index = state.battle.enemyHand.indexOf(cardId);
    if (index >= 0) state.battle.enemyHand.splice(index, 1);
  }

  function findPlayerSummonCell() {
    for (let x = 0; x < 2; x += 1) {
      for (let y = 0; y < 5; y += 1) {
        const cell = `${x}-${y}`;
        if (isCellEmpty(cell)) return cell;
      }
    }
    return null;
  }

  function findEnemySummonCell() {
    for (let x = 6; x < 8; x += 1) {
      for (let y = 0; y < 5; y += 1) {
        const cell = `${x}-${y}`;
        if (isCellEmpty(cell)) return cell;
      }
    }
    return null;
  }

  function isPlayerSummonCell(cellId) {
    return parseCellId(cellId).x < 2;
  }

  function isCellEmpty(cellId) {
    const { x, y } = parseCellId(cellId);
    return !state.battle.board[y][x];
  }

  function getUnitAt(cellId) {
    const { x, y } = parseCellId(cellId);
    const unitId = state.battle.board[y][x];
    return unitId ? state.battle.units[unitId] : null;
  }

  function getNeighbors(cellId) {
    const { x, y } = parseCellId(cellId);
    return [
      [x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]
    ].filter(([nx, ny]) => nx >= 0 && nx < 8 && ny >= 0 && ny < 5).map(([nx, ny]) => `${nx}-${ny}`);
  }

  function getAttackRange(unit) {
    const card = CARDS_BY_ID[unit.cardId];
    if (card.id === 'sol-lumenshot') return 2;
    if (card.id === 'ember-hellkite' && !unit.moved) return 2;
    return 1;
  }

  function isCellVisible(cellId) {
    if (!state.battle) return true;
    const friendlyUnits = Object.values(state.battle.units).filter((unit) => unit.owner === 'player');
    return friendlyUnits.some((unit) => getDistance(unit.cellId, cellId) <= 1) || parseCellId(cellId).x < 4;
  }

  function checkBattleEnd() {
    const battle = state.battle;
    if (!battle || battle.result) return;
    if (battle.enemyChampion.currentHp <= 0) battle.result = battleRewards(true);
    if (battle.playerChampion.currentHp <= 0) battle.result = battleRewards(false);
  }

  function battleRewards(victory) {
    const easy = state.battle.difficulty === 'easy';
    if (victory) {
      const shards = easy ? 50 : 120;
      const crystals = easy ? 5 : 15;
      state.data.shards += shards;
      state.data.crystals += crystals;
      state.data.stats.victories[easy ? 'easy' : 'normal'] += 1;
      saveData();
      renderResources();
      return { title: 'Victoire', text: `Récompenses : +${shards} shards, +${crystals} crystals.` };
    }
    state.data.shards += 20;
    state.data.crystals += 2;
    state.data.stats.defeats += 1;
    saveData();
    renderResources();
    return { title: 'Défaite', text: 'Récompenses de consolation : +20 shards, +2 crystals.' };
  }

  function closeBattleResult() {
    state.battle = null;
    switchScreen('combat');
  }

  function renderShop(root) {
    const mount = root || document.getElementById('screenRoot');
    mount.innerHTML = `
      <section class="screen two-columns">
        <div class="panel">
          <h2>Boutique simulée</h2>
          <p>Pas de vrai paiement ici. Juste des boutons qui mentent honnêtement.</p>
          <div class="shop-grid">
            <button class="shop-pack" data-action="buyPack" data-pack="small">500 Shards</button>
            <button class="shop-pack" data-action="buyPack" data-pack="medium">1200 Shards</button>
            <button class="shop-pack" data-action="buyPack" data-pack="large">2500 Shards</button>
          </div>
          <button data-action="redeemCrystals">Échanger 50 crystals contre une Rare+</button>
        </div>
        <div class="panel">
          <h2>Patch Notes</h2>
          ${(state.data.stats.versionHistory || []).map((entry) => `<div class="history-item"><strong>${entry.version} — ${entry.name}</strong><span>${new Date(entry.date).toLocaleString()}</span><em>${entry.notes.join(' • ')}</em></div>`).join('')}
        </div>
      </section>
    `;
  }

  function buyShards(pack) {
    const values = { small: 500, medium: 1200, large: 2500 };
    state.data.shards += values[pack] || 0;
    saveData();
    renderResources();
    renderShop();
  }

  function renderFilters(group, filters) {
    return `
      <div class="filters">
        <select name="faction" data-filter-group="${group}">${renderOptions([{ id: 'all', name: 'Toutes factions' }, ...FACTIONS], filters.faction)}</select>
        <select name="rarity" data-filter-group="${group}">${renderOptions([{ id: 'all', name: 'Toutes raretés' }, ...RARITY_ORDER.map((id) => ({ id, name: RARITY_LABELS[id] }))], filters.rarity)}</select>
        <select name="type" data-filter-group="${group}">${renderOptions([{ id: 'all', name: 'Tous types' }, { id: 'unit', name: 'Unit' }, { id: 'spell', name: 'Spell' }, { id: 'champion', name: 'Champion' }], filters.type)}</select>
      </div>
    `;
  }

  function renderOptions(options, value) {
    return options.map((option) => `<option value="${option.id}" ${option.id === value ? 'selected' : ''}>${option.name}</option>`).join('');
  }

  function getFilteredCards(filters) {
    return CARDS.filter((card) => {
      if (filters.faction !== 'all' && card.faction !== filters.faction) return false;
      if (filters.rarity !== 'all' && card.rarity !== filters.rarity) return false;
      if (filters.type !== 'all' && card.type !== filters.type) return false;
      return true;
    });
  }

  function getScaledStats(card, level) {
    const scale = 1 + Math.max(0, level - 1) * 0.1;
    return {
      attack: Math.round(card.attack * scale),
      defense: Math.round(card.defense * scale),
      hp: Math.round(card.hp * scale),
      speed: card.speed
    };
  }

  function getFaction(factionId) {
    return FACTIONS.find((faction) => faction.id === factionId) || FACTIONS[0];
  }

  function parseCellId(cellId) {
    const [x, y] = cellId.split('-').map(Number);
    return { x, y };
  }

  function getDistance(from, to) {
    const a = parseCellId(from);
    const b = parseCellId(to);
    return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  }

  function shuffle(array) {
    const clone = array.slice();
    for (let i = clone.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [clone[i], clone[j]] = [clone[j], clone[i]];
    }
    return clone;
  }

  function flashMessage(message) {
    alert(message);
  }

  function escapeHtml(value) {
    return value.replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[char]));
  }
})();
