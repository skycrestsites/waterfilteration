/* HomeForm System Finder & Out-the-Door Price Calculator */
(function () {
  'use strict';

  // Paste your CRM / Zapier / GoHighLevel inbound webhook URL here. Leave empty to log events locally only.
  var WEBHOOK_URL = '';

  // Master 3-digit ZIP prefix table (hardness in grains per gallon)
  var ZIP_TABLE = {
    '450': { region: 'Butler & Warren Counties, OH', cities: 'Mason, West Chester, Hamilton, Monroe, Middletown, Lebanon, Oxford, Fairfield', range: [8, 24], gpg: 16, source: 'Butler & Warren County Municipal Water Quality Reports (CCRs) & Great Miami Buried Valley Aquifer USGS Data' },
    '451': { region: 'East Cincinnati & Clermont/Brown Counties, OH', cities: 'Loveland, Milford, Batavia, Wilmington, Hillsboro, Blanchester', range: [8, 20], gpg: 15, source: 'Clermont County Water Resources, Loveland Water Works & GCWW Annual Water Quality Reports' },
    '452': { region: 'Cincinnati Metro & Hamilton County, OH', cities: 'Cincinnati, Blue Ash, Hyde Park, Montgomery, Anderson, Colerain, Springdale', range: [7.5, 12], gpg: 10, source: 'Greater Cincinnati Water Works (GCWW) Annual Consumer Confidence Report' },
    '453': { region: 'Greater Dayton Suburbs & Miami Valley, OH', cities: 'Springboro, Centerville, Beavercreek, Xenia, Fairborn, Troy, Piqua, Greenville, Eaton', range: [8, 24], gpg: 18, source: 'Greene County Sanitary Engineering, Montgomery County & Miami Valley Municipal Water Quality Reports' },
    '454': { region: 'Dayton & Montgomery County, OH', cities: 'Dayton, Kettering, Oakwood, Miamisburg, Vandalia, Trotwood', range: [8, 19], gpg: 14, source: 'City of Dayton Department of Water & Montgomery County Environmental Services Annual Reports' },
    '455': { region: 'Springfield & Clark County, OH', cities: 'Springfield, New Carlisle, Enon', range: [8.5, 18], gpg: 14, source: 'City of Springfield Water Division & Clark County Utilities Consumer Confidence Reports' },
    '456': { region: 'South-Central Ohio', cities: 'Chillicothe, Washington Court House, Waverly, Peebles', range: [8, 16], gpg: 12, source: 'City of Chillicothe Utilities & USGS Scioto Valley Groundwater Surveys' },
    '410': { region: 'Northern Kentucky', cities: 'Covington, Florence, Erlanger, Independence, Fort Thomas, Newport, Alexandria, Burlington, Union', range: [6.5, 8.5], gpg: 8, source: 'Northern Kentucky Water District (NKWD) Annual Water Quality Report' },
    '470': { region: 'Southeast Indiana', cities: 'Lawrenceburg, Batesville, Aurora, Brookville, Greensburg, Versailles', range: [18, 27], gpg: 20, source: 'Batesville, Lawrenceburg & Regional Southeast Indiana Municipal Water Quality Reports' },
    '472': { region: 'South-Central Indiana', cities: 'Columbus, Shelbyville, North Vernon', range: [16, 19], gpg: 18, source: 'Indiana American Water (Shelbyville) & Columbus City Utilities Annual Water Quality Reports' },
    '473': { region: 'East-Central Indiana', cities: 'Richmond, Muncie, Connersville, New Castle, Rushville', range: [18, 22], gpg: 20, source: 'Indiana American Water (Muncie & Richmond) Annual Consumer Confidence Reports' }
  };

  var SYSTEMS = {
    single: {
      name: 'WH FilterSoft (Single Tank) + Tankless RO',
      title: 'WH FilterSoft Single Tank',
      tag: 'Most popular',
      price: 2995,
      image: 'assets/img/products/softener-carbon.webp',
      catalytic: true,
      blurb: 'Coconut shell carbon and high-capacity softening resin in one sleek tank. Removes chlorine taste and odor, stops scale, and protects every fixture and appliance.'
    },
    max: {
      name: 'WH FilterSoft MAX (Dual Tank) + Tankless RO',
      title: 'WH FilterSoft MAX Dual Tank',
      tag: 'Max filtration',
      price: 3995,
      image: 'assets/img/products/dual-tank.webp',
      catalytic: true,
      blurb: 'A dedicated full-size carbon tank plus a dedicated softening tank. Built for bigger households and peak water use, so filtration never drops your shower pressure.'
    },
    well: {
      name: 'Well Water Iron Breaker AIO + Tankless RO',
      title: 'Well Water Iron Breaker AIO',
      tag: 'Private wells',
      price: 2995,
      image: 'assets/img/products/well-aio.webp',
      catalytic: false,
      blurb: 'Chemical-free air injection oxidation that breaks down iron, manganese and sulfur. Ends orange staining and rotten egg odor at the source.'
    }
  };

  var RO_CREDIT = 350;
  var CATALYTIC_PRICE = 100;
  var GALLONS_PER_PERSON = 75;
  var WELL_GPG_BUMP = 4;
  var WELL_GPG_CAP = 25;
  var STORE_KEY = 'hf-calculator';

  var root = document.getElementById('quote');
  var results = document.getElementById('results');
  if (!root || !results) return;

  var state = {
    step: 1,
    zip: '', source: 'city',
    people: null, bathrooms: null, location: '',
    tier: 'single', catalytic: false, wellSymptom: 'stains', labGpg: '',
    firstName: '', phone: '', email: '', contact: 'Text Message',
    street: '', bestTime: '',
    removeRo: false, stepDown: false,
    unlocked: false, submitted: false, partialSent: false
  };

  // Storage (wrapped: private browsing can throw)
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) {}
  }
  function load() {
    try {
      var saved = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
      if (saved) Object.keys(state).forEach(function (k) { if (k in saved) state[k] = saved[k]; });
    } catch (e) {}
  }

  // Helpers
  function $(sel, ctx) { return (ctx || document).querySelector(sel); }
  function $all(sel, ctx) { return Array.prototype.slice.call((ctx || document).querySelectorAll(sel)); }
  function money(n) { return '$' + n.toLocaleString('en-US'); }
  function num(n) { return Math.round(n).toLocaleString('en-US'); }

  function zipInfo(zip) {
    if (!/^\d{5}$/.test(zip)) return null;
    var row = ZIP_TABLE[zip.substring(0, 3)];
    return row ? row : { region: null };
  }

  function peopleCount() { return { '1-2': 2, '3-4': 4, '5-6': 6, '7+': 7 }[state.people] || 4; }
  function bathCount() { return { '1-2': 2, '2.5-3': 3, '3.5+': 4 }[state.bathrooms] || 2; }

  function effectiveGpg() {
    var info = zipInfo(state.zip);
    var base = info && info.gpg ? info.gpg : 14;
    if (state.source !== 'well') return base;
    var lab = parseFloat(state.labGpg);
    if (lab > 0) return Math.min(lab, 60);
    return Math.min(base + WELL_GPG_BUMP, WELL_GPG_CAP);
  }

  function sizing() {
    var daily = peopleCount() * GALLONS_PER_PERSON;
    var dailyGrains = daily * effectiveGpg();
    return { dailyGallons: daily, dailyGrains: dailyGrains, weeklyGrains: dailyGrains * 7 };
  }

  // Decision rules restricted to the three in-stock systems
  function recommendedKey() {
    if (state.source === 'well') return 'well';
    var s = sizing();
    if (state.tier === 'max' || s.weeklyGrains > 32000 || bathCount() >= 4 || peopleCount() >= 6) return 'max';
    return 'single';
  }

  function activeKey() {
    var key = recommendedKey();
    return key === 'max' && state.stepDown ? 'single' : key;
  }

  function quote() {
    var key = activeKey();
    var sys = SYSTEMS[key];
    var price = sys.price;
    var catalytic = sys.catalytic && state.catalytic;
    if (catalytic) price += CATALYTIC_PRICE;
    if (state.removeRo) price -= RO_CREDIT;
    return { key: key, system: sys, price: price, catalytic: catalytic, includesRo: !state.removeRo };
  }

  function hardnessLabel(gpg) {
    if (gpg < 3.5) return 'Slightly hard';
    if (gpg < 7) return 'Moderately hard';
    if (gpg < 10.5) return 'Hard';
    return 'Very hard';
  }

  // Webhooks
  function payload(event) {
    var info = zipInfo(state.zip) || {};
    var q = quote();
    var s = sizing();
    return {
      event: event,
      timestamp: new Date().toISOString(),
      lead: {
        first_name: state.firstName || null,
        phone: state.phone || null,
        email: state.email || null,
        preferred_contact: state.contact,
        street_address: state.street || null,
        best_time: state.bestTime || null,
        callback_requested: event === 'priority_callback_requested'
      },
      water_profile: {
        zip: state.zip,
        in_service_area: !!info.region,
        region: info.region || null,
        source: { city: 'City Water', well: 'Private Well', unsure: 'Not Sure' }[state.source],
        people: peopleCount(),
        bathrooms: bathCount(),
        install_location: state.location || null,
        effective_gpg: effectiveGpg(),
        weekly_grains: Math.round(s.weeklyGrains)
      },
      quote: {
        recommended_system: state.removeRo ? q.system.name.replace(' + Tankless RO', '') : q.system.name,
        out_the_door_price: q.price,
        includes_ro: q.includesRo,
        catalytic_carbon: q.catalytic,
        stepped_down_to_single: recommendedKey() === 'max' && state.stepDown
      }
    };
  }

  function send(event, useBeacon) {
    var data = payload(event);
    try { localStorage.setItem('hf-last-event', JSON.stringify(data)); } catch (e) {}
    if (window.console) console.info('[HomeForm]', event, data);
    if (!WEBHOOK_URL) return;
    var body = JSON.stringify(data);
    // text/plain keeps the request "simple" so it works cross-origin without a CORS preflight
    var blob = new Blob([body], { type: 'text/plain;charset=UTF-8' });
    if ((useBeacon || !window.fetch) && navigator.sendBeacon && navigator.sendBeacon(WEBHOOK_URL, blob)) return;
    if (window.fetch) fetch(WEBHOOK_URL, { method: 'POST', body: blob, mode: 'no-cors', keepalive: true }).catch(function () {});
  }

  // Partial / bounced lead capture
  function maybeSendPartial() {
    if (state.submitted || state.partialSent) return;
    if (!state.phone && !state.email) return;
    state.partialSent = true;
    save();
    send('partial_bounce_lead', true);
  }
  window.addEventListener('pagehide', maybeSendPartial);
  window.addEventListener('beforeunload', maybeSendPartial);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') maybeSendPartial(); });

  // Wizard
  var steps = $all('.calc-step', root);
  var progress = $all('.calc-progress span', root);
  var stepLabel = $('[data-step-label]', root);

  function showStep(n) {
    state.step = n;
    steps.forEach(function (el) { el.hidden = +el.getAttribute('data-step') !== n; });
    progress.forEach(function (el, i) { el.classList.toggle('done', i < n); });
    if (stepLabel) stepLabel.textContent = 'Step ' + n + ' of 4';
    $all('[data-branch]', root).forEach(function (el) {
      var branch = el.getAttribute('data-branch');
      el.hidden = branch === 'well' ? state.source !== 'well' : state.source === 'well';
    });
    save();
  }

  function renderZip() {
    var box = $('[data-zip-result]', root);
    var info = zipInfo(state.zip);
    if (!info) { box.hidden = true; return; }
    box.hidden = false;
    if (info.region) {
      box.className = 'calc-zip in';
      box.innerHTML = '<strong>Great news, you\'re in our service area.</strong> ' + info.region +
        ' water typically tests <b>' + info.range[0] + ' to ' + info.range[1] + ' GPG</b> (' + hardnessLabel(info.gpg).toLowerCase() + ').' +
        '<small>Source: ' + info.source + '</small>';
    } else {
      box.className = 'calc-zip edge';
      box.innerHTML = '<strong>ZIP ' + state.zip + ' is near the outer edge of our current Cincinnati, Dayton and Northern Kentucky service circle.</strong> Continue through to get your water profile and request a custom check!';
    }
  }

  function setChoice(group, value) {
    $all('[data-choice="' + group + '"]', root).forEach(function (btn) {
      var on = btn.getAttribute('data-value') === String(value);
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function error(step, msg) {
    var el = $('.calc-step[data-step="' + step + '"] .calc-error', root);
    if (el) { el.textContent = msg || ''; el.hidden = !msg; }
  }

  function validate(step) {
    if (step === 1 && !/^\d{5}$/.test(state.zip)) return 'Enter a 5-digit ZIP code.';
    if (step === 2 && (!state.people || !state.bathrooms)) return 'Choose your household size and bathrooms.';
    if (step === 4) {
      if (!state.firstName.trim()) return 'Enter your first name.';
      if (state.phone.replace(/\D/g, '').length < 10) return 'Enter a valid phone number.';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(state.email)) return 'Enter a valid email address.';
    }
    return '';
  }

  root.addEventListener('click', function (e) {
    var choice = e.target.closest('[data-choice]');
    if (choice) {
      var group = choice.getAttribute('data-choice');
      var value = choice.getAttribute('data-value');
      if (group === 'source') state.source = value;
      if (group === 'people') state.people = value;
      if (group === 'bathrooms') state.bathrooms = value;
      if (group === 'tier') state.tier = value;
      if (group === 'catalytic') state.catalytic = value === 'yes';
      if (group === 'well') state.wellSymptom = value;
      if (group === 'contact') state.contact = value;
      setChoice(group, value);
      save();
      return;
    }
    var nav = e.target.closest('[data-nav]');
    if (!nav) return;
    var dir = nav.getAttribute('data-nav');
    if (dir === 'back') { showStep(Math.max(1, state.step - 1)); return; }
    var msg = validate(state.step);
    error(state.step, msg);
    if (msg) return;
    if (dir === 'next') showStep(state.step + 1);
    if (dir === 'reveal') unlock();
  });

  root.addEventListener('input', function (e) {
    var t = e.target;
    if (t.name === 'zip') { t.value = t.value.replace(/\D/g, '').slice(0, 5); state.zip = t.value; renderZip(); }
    if (t.name === 'location') state.location = t.value;
    if (t.name === 'lab_gpg') state.labGpg = t.value;
    if (t.name === 'first_name') state.firstName = t.value;
    if (t.name === 'email') state.email = t.value.trim();
    if (t.name === 'phone') {
      var d = t.value.replace(/\D/g, '').slice(0, 10);
      t.value = d.length > 6 ? '(' + d.slice(0, 3) + ') ' + d.slice(3, 6) + '-' + d.slice(6) : d.length > 3 ? '(' + d.slice(0, 3) + ') ' + d.slice(3) : d;
      state.phone = t.value;
    }
    save();
  });
  root.addEventListener('change', function (e) { if (e.target.name === 'location') { state.location = e.target.value; save(); } });

  function unlock() {
    state.unlocked = true;
    state.submitted = true;
    state.removeRo = false;
    state.stepDown = false;
    save();
    send('quote_unlocked');
    root.classList.add('calc-done');
    renderResults();
    results.hidden = false;
    setTimeout(function () { results.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 120);
  }

  // Results dashboard
  function renderResults() {
    var info = zipInfo(state.zip) || {};
    var q = quote();
    var s = sizing();
    var gpg = effectiveGpg();
    var rec = recommendedKey();

    $('[data-r-name]', results).textContent = q.system.title;
    $('[data-r-tag]', results).textContent = q.system.tag;
    $('[data-r-img]', results).src = q.system.image;
    $('[data-r-blurb]', results).textContent = q.system.blurb;
    $('[data-r-price]', results).textContent = money(q.price);
    $('[data-r-first]', results).textContent = state.firstName ? state.firstName + ', here' : 'Here';

    var lines = [
      [q.system.title, money(q.system.price)],
      ['Tankless reverse osmosis drinking water system', q.includesRo ? 'Included' : '<s>Included</s> Removed'],
      ['Professional installation & standard fittings', 'Included']
    ];
    if (q.catalytic) lines.splice(1, 0, ['Catalytic carbon upgrade (chloramine & sulfur odor)', '+' + money(CATALYTIC_PRICE)]);
    if (!q.includesRo) lines.push(['Budget option: RO removed', '-' + money(RO_CREDIT)]);
    $('[data-r-lines]', results).innerHTML = lines.map(function (l) { return '<li><span>' + l[0] + '</span><b>' + l[1] + '</b></li>'; }).join('');
    $('[data-r-ro]', results).hidden = !q.includesRo;

    // Down-sell drawer
    var stepDownRow = $('[data-downsell="stepdown"]', results);
    stepDownRow.hidden = rec !== 'max';
    $('[name="ds_ro"]', results).checked = state.removeRo;
    $('[name="ds_step"]', results).checked = state.stepDown;

    // Water report
    var region = info.region || 'Outside our standard service area';
    $('[data-w-region]', results).textContent = region;
    $('[data-w-gpg]', results).textContent = (Math.round(gpg * 10) / 10) + ' GPG';
    $('[data-w-label]', results).textContent = hardnessLabel(gpg);
    $('[data-w-range]', results).textContent = info.range ? 'Typical municipal range: ' + info.range[0] + ' to ' + info.range[1] + ' GPG' : 'Estimated using a regional average';
    $('[data-w-meter]', results).style.width = Math.min(100, gpg / 25 * 100) + '%';
    var note = '';
    if (state.source === 'well') note = parseFloat(state.labGpg) > 0 ? 'Using your lab test value for your private well.' : 'Private wells run harder than city water, so we added 4 GPG to your area baseline.';
    $('[data-w-note]', results).textContent = note;
    $('[data-w-note]', results).hidden = !note;
    $('[data-w-source]', results).textContent = info.source || 'Regional municipal water quality reports';

    // Why it fits
    $('[data-f-daily]', results).textContent = num(s.dailyGallons);
    $('[data-f-grains]', results).textContent = num(s.dailyGrains);
    $('[data-f-weekly]', results).textContent = num(s.weeklyGrains);
    var why;
    if (q.key === 'well') {
      why = 'Private well water carries iron, manganese and sulfur that a softener alone can\'t handle. The Iron Breaker AIO uses air injection to oxidize and filter them out before they reach your fixtures. If your well is also very hard, your team member can talk through pairing a softener.';
    } else if (q.key === 'max') {
      why = 'With ' + num(s.weeklyGrains) + ' grains of hardness entering your home each week' + (bathCount() >= 4 ? ' and ' + state.bathrooms + ' bathrooms' : '') + ', a dual-tank system keeps up with peak demand. Separate carbon and softening tanks mean full flow to every shower and a longer life for the softening resin.';
    } else {
      why = 'Your household\'s ' + num(s.weeklyGrains) + ' weekly grains fit comfortably within a single-tank system\'s regeneration cycle. Carbon removes chlorine first, which protects the softening resin so it lasts 10 to 15 years.';
    }
    if (recommendedKey() === 'max' && state.stepDown) why = 'You chose to step down to the single tank to save. It will still soften and filter your whole home; it will simply regenerate more often than the dual-tank system we recommended for your water use.';
    $('[data-f-why]', results).textContent = why;

    // Maintenance
    var bags = ((s.weeklyGrains / 1000) * 0.25 * 4.33) / 40;
    var items = [];
    if (q.key === 'well') {
      items.push(['AIO well media', '6 to 8 years', 'Plus a yearly injector screen check and valve cleaning.']);
    } else {
      items.push(['Whole-home carbon media', '5 to 7 years', 'Protects your softening resin from chlorine so the resin lasts 10 to 15 years.']);
      items.push(['Salt (high-purity pellets)', '~' + Math.max(1, Math.round(bags * 40)) + ' lbs / month', 'About ' + (Math.round(bags * 10) / 10 || 0.1) + ' of a 40 lb bag each month, based on your water use.']);
    }
    if (q.includesRo) {
      items.push(['Tankless RO pre-filters', 'Every 12 months', 'Twist-and-lock cartridges, no tools needed.']);
      items.push(['RO membrane', '24 to 36 months', 'No storage tank to sanitize with tankless RO.']);
    }
    $('[data-m-list]', results).innerHTML = items.map(function (i) {
      return '<li><div><strong>' + i[0] + '</strong><span>' + i[2] + '</span></div><b>' + i[1] + '</b></li>';
    }).join('');
    $all('[data-tutorial="salt"]', results).forEach(function (el) { el.hidden = q.key === 'well'; });
    $all('[data-tutorial="ro"]', results).forEach(function (el) { el.hidden = !q.includesRo; });
  }

  results.addEventListener('change', function (e) {
    if (e.target.name === 'ds_ro') state.removeRo = e.target.checked;
    if (e.target.name === 'ds_step') state.stepDown = e.target.checked;
    if (e.target.name === 'ds_ro' || e.target.name === 'ds_step') {
      save();
      renderResults();
      send('downsell_adjusted');
    }
  });

  // Callback modal
  var modal = document.getElementById('callback');
  $all('[data-open-callback]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      if (!modal) return;
      modal.classList.remove('sent');
      if (modal.showModal) modal.showModal(); else modal.setAttribute('open', '');
    });
  });
  if (modal) {
    modal.addEventListener('click', function (e) {
      if (e.target === modal || e.target.closest('[data-close]')) modal.close ? modal.close() : modal.removeAttribute('open');
    });
    var form = $('form', modal);
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      state.street = form.street.value.trim();
      state.bestTime = form.best_time.value;
      if (!state.street) { form.street.focus(); return; }
      save();
      send('priority_callback_requested');
      modal.classList.add('sent');
    });
  }

  // Restore a visitor's progress
  load();
  $('[name="zip"]', root).value = state.zip;
  $('[name="first_name"]', root).value = state.firstName;
  $('[name="phone"]', root).value = state.phone;
  $('[name="email"]', root).value = state.email;
  $('[name="lab_gpg"]', root).value = state.labGpg;
  if (state.location) $('[name="location"]', root).value = state.location;
  setChoice('source', state.source);
  setChoice('people', state.people);
  setChoice('bathrooms', state.bathrooms);
  setChoice('tier', state.tier);
  setChoice('catalytic', state.catalytic ? 'yes' : 'no');
  setChoice('well', state.wellSymptom);
  setChoice('contact', state.contact);
  renderZip();
  if (state.unlocked) {
    root.classList.add('calc-done');
    renderResults();
    results.hidden = false;
  }
  showStep(state.unlocked ? 4 : state.step);

  // Restart
  $all('[data-calc-restart]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      state.unlocked = false; state.submitted = false; state.partialSent = false;
      state.removeRo = false; state.stepDown = false;
      root.classList.remove('calc-done');
      results.hidden = true;
      showStep(1);
      root.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });
})();
