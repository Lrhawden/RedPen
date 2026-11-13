/**
 * What exam board examiners say about students' answers, distilled into short notes and matched to
 * questions by topic. Pure; no I/O.
 *
 * Source: AQA GCSE Physics 8463 Paper 1 examiner reports, Foundation (June 2019, 2022 to 2025) and
 * Higher (November 2020, June 2022 to 2025). The notes are written in our own words and record the
 * decisions examiners made again and again: what was credited, what was not, and the mistakes
 * students keep making. They are not the reports' text.
 *
 * The notes go into the paper's guidance, which every marker, the feedback writer, the breakdown
 * writer and the class examiner report read. Matching depends only on the paper and the question,
 * never on a student, so the marking request's cached opening stays identical for every script.
 *
 * They are used only on AQA physics papers (examinerNotesApply). Topics are matched by keywords, and
 * the same words turn up in other subjects: a chemistry question on why sodium chloride has a high
 * melting point was given the static electricity and latent heat notes.
 */

export interface TopicNotes {
  topic: string;
  /** The question matches when its wording, mark scheme or topic contains any of these. */
  match: RegExp;
  notes: string[];
}

export const EXAMINER_NOTES_SOURCE = "AQA GCSE Physics 8463 Paper 1 examiner reports, 2019 to 2025";

/** The paper a question belongs to: its exam board and the title the teacher gave it. */
export interface NotesPaper { board?: string | null; title?: string | null }

/**
 * Whether the notes may be used on this paper: the board is AQA and the title says it is physics.
 * A paper has no subject field, so the title is the only evidence; a paper that does not say
 * "physics" gets no notes and is marked from its mark scheme alone, as every paper was before.
 */
export function examinerNotesApply(paper: NotesPaper | null | undefined): boolean {
  return (paper?.board ?? "").trim().toUpperCase() === "AQA" && /physics/i.test(paper?.title ?? "");
}

export const TOPIC_NOTES: TopicNotes[] = [
  {
    topic: "Energy resources",
    match: /renewable|fossil fuel|energy resource|solar|wind turbine|tidal|hydro-?electric|biofuel|geothermal|power station|global warming|greenhouse/i,
    notes: [
      "Renewable needs the idea that the resource is replenished (or replaced) as it is used. 'Won't run out', 'can be used again' and 'sustainable' are not credited.",
      "Non-renewable needs the idea of a finite or limited supply, not just the opposite of the renewable answer.",
      "Nuclear is non-renewable and biofuel is renewable; students often swap them. Oil is taken to mean crude oil, so non-renewable.",
      "Carbon dioxide links to global warming or the greenhouse effect. Linking it to the ozone layer is wrong, and 'air pollution' alone is too vague.",
      "Environmental impact means effects on the environment, not reliability, efficiency or cost. Comparisons must say something about both options.",
      "Electric cars still cause carbon dioxide because the electricity to charge them is generated, often from fossil fuels.",
    ],
  },
  {
    topic: "Energy stores and efficiency",
    match: /energy store|kinetic energy|potential energy|efficien|dissipat|wasted energy|useful energy|energy transfer/i,
    notes: [
      "Store names need 'potential' where it belongs: 'gravitational energy' or 'elastic energy' alone is not credited. KE, GPE, EPE, Ek and Ep are accepted.",
      "Naming stores is not enough: say which store increases or decreases, or what is transferred to what.",
      "Absolute statements such as 'no energy is wasted' or 'it saves energy' are not credited; say less energy is dissipated or wasted.",
      "'Saves money' only scores when linked to lower energy use or bills.",
      "Efficiency must use useful and total output and input as asked; giving the power form when the energy form is asked, or multiplying a decimal answer by 100, loses marks.",
    ],
  },
  {
    topic: "Kinetic, gravitational and elastic potential energy",
    match: /kinetic energy|E_?k|gravitational potential|E_?p\b|elastic potential|E_?e\b|spring constant|extension|bungee|spring/i,
    notes: [
      "Commonest errors: not squaring the speed or the extension, and leaving out the 0.5.",
      "Extension is the change in length, not the stretched length. Lengths in cm must be converted to m.",
      "Converting a mass that is already in kg into grams is a physics error.",
      "'Over-extended' is not enough; 'exceeds the elastic limit' or 'limit of proportionality' is.",
    ],
  },
  {
    topic: "Specific heat capacity and latent heat",
    match: /specific heat|heat capacity|latent heat|temperature change|thermal energy|insulat|joulemeter|immersion heater|melting|boiling|change of state/i,
    notes: [
      "Use the temperature change, not a final temperature; a calculation using a temperature instead of a change scores no marks for that step.",
      "Put brackets round a denominator when dividing; answers like 0.0245 instead of 245 come from missing brackets.",
      "Specific latent heat uses the change in mass, not one of the masses given.",
      "During a change of state the temperature stays the same and the energy increases the particles' potential energy, not their kinetic energy.",
      "A good method says how the mass of water is measured (a balance) and which instrument measures each quantity.",
      "Credited ways to reduce energy loss: a lid, named insulation, foil, a heatproof mat. Students confuse specific heat capacity with thermal conductivity and insulation.",
      "'Evaporation' or 'change of state' is too vague when a particular change of state is asked for.",
    ],
  },
  {
    topic: "Particle model and gas pressure",
    match: /particle|pressure|gas|density|solid|liquid|internal energy|syringe|tyre|balloon/i,
    notes: [
      "Gas pressure: particles collide with the walls of the container. 'Collisions between particles' is not credited.",
      "More collisions must be per second, more frequent or at a greater rate; 'more collisions' alone is not enough.",
      "Higher temperature means a higher mean kinetic energy or speed of the particles; 'particles vibrate more' is not credited for a gas.",
      "At constant temperature, pressure × volume is constant (not pressure ÷ volume).",
      "Gas particles move in random directions.",
      "Comparing states needs comparisons of both the arrangement and the movement of the particles.",
    ],
  },
  {
    topic: "Density and measuring volume",
    match: /density|displacement|eureka|measuring cylinder|volume of (the )?(stone|object|ring)|irregular/i,
    notes: [
      "Mass is measured with a balance (or 'scales'); 'a scale' or 'weigh it on a ruler' is not credited.",
      "Volume of an object by displacement is the difference between two readings, not their mean.",
      "Uncertainty is half the range; students often give the maximum and minimum the wrong way round.",
    ],
  },
  {
    topic: "Practical skills and measurement",
    match: /resolution|precision|precise|accura|repeatab|reproducib|anomal|random error|systematic error|zero error|variable|hazard|risk|mean|repeat/i,
    notes: [
      "Resolution is the smallest change an instrument can show; answers must give the value or decimal places. 'High' or 'low resolution' alone is not credited. Students confuse resolution with range and with precision.",
      "Repeatable: the same person with the same method gets similar results. Reproducible: different people, methods or equipment get similar results.",
      "A zero error is a reading when nothing is being measured; it is corrected by subtracting it. 'There is no error' is wrong.",
      "Reasons to repeat: to identify anomalies or reduce the effect of random errors. 'In case of a mistake', 'stops anomalies' and 'stops random errors' are not credited.",
      "'It is more accurate' on its own is never enough as a reason.",
      "A hazard must be named; a risk alone (shock, burn) is not credited but is ignored alongside a hazard.",
      "Independent, dependent and control variables are often confused; control variables are frequently given as the dependent variable.",
      "Categoric data goes on a bar chart; the reason needs 'categoric' or 'not continuous', not 'easier to read'.",
      "A line of best fit passes through or close to the points; dot-to-dot lines are not credited.",
    ],
  },
  {
    topic: "Circuits and resistance",
    match: /circuit|resistance|resistor|ammeter|voltmeter|potential difference|\bp\.?d\.?\b|current|thermistor|\bLDR\b|diode|\bLED\b|filament|series|parallel|ohm/i,
    notes: [
      "Ammeters go in series and voltmeters in parallel; a voltmeter in series means the circuit would not work.",
      "In series, the p.d. is shared between components (equally when resistances are equal); 'because it is a series circuit' is not a reason.",
      "Adding resistors in parallel lowers the total resistance because there are more paths, so the total current increases. 'The resistance is shared' is wrong.",
      "A diode or LED lets current flow in one direction only.",
      "Current flows; potential difference does not. Direct p.d. is always positive or in one direction; 'the p.d. flows one way' is not credited.",
      "A method to vary p.d. or resistance must say how (for example a variable resistor); 'increase the resistance' alone is not credited. Negative readings need the supply reversed, not just the meter connections.",
      "Students misread graph scales (0.8 for 0.08).",
    ],
  },
  {
    topic: "Electrical power, energy and charge",
    match: /power|energy transferred|charge flow|\bkW\b|\bmA\b|\bmW\b|watt|joule|coulomb|E\s*=\s*Pt|Q\s*=\s*It|E\s*=\s*QV|P\s*=\s*IV|I\^?2\s*R|I²R/i,
    notes: [
      "The commonest lost mark is a unit conversion: mA to A, mW or kW to W, kJ to J, minutes or hours to seconds. A correct method with an unconverted value usually loses only that mark.",
      "In P = I²R the current must be squared.",
      "Students multiply the two numbers given whatever the equation; check the equation was actually used.",
      "Power and energy are different quantities and are often confused.",
    ],
  },
  {
    topic: "Mains electricity and the National Grid",
    match: /mains|plug|live wire|neutral|earth wire|fuse|national grid|transformer|step-?up|step-?down|230|50 ?hz/i,
    notes: [
      "UK mains is 230 V (not 240 V) at 50 Hz.",
      "Wire colours: live brown, neutral blue, earth green and yellow stripes.",
      "Step-up transformers increase the p.d. and decrease the current, so less energy is dissipated in the cables. 'No energy is lost' is not credited, and students often swap which quantity increases.",
      "A low p.d. is safe because it is not enough to cause a shock; 'no risk' alone is not credited.",
    ],
  },
  {
    topic: "Static electricity and electric fields",
    match: /static|charged|electric field|spark|dome|van de graaff|attract|repel|repulsion/i,
    notes: [
      "Touching a charged object gives you the same charge as it; then like charges repel.",
      "Charging is by transfer of electrons; protons or 'positive electrons' moving is a physics error.",
      "'Opposite charges attract' does not explain repulsion, and magnetic poles are not credited.",
      "An electric field is the region where a charged particle experiences a force; field strength decreases with distance from the charge.",
    ],
  },
  {
    topic: "Radioactivity, half-life and safety",
    match: /radioactiv|half-?life|alpha|beta|gamma|isotope|activity|becquerel|\bBq\b|irradiat|contaminat|background radiation|decay|nuclear radiation|ionis/i,
    notes: [
      "Alpha is two protons and two neutrons (a helium nucleus); adding 'a helium atom' contradicts it. Beta is a high-speed electron from the nucleus.",
      "Isotopes have the same number of protons and a different number of neutrons. Any numbers given as examples must be correct; electrons are ignored.",
      "Half-life must say what halves: the number of unstable nuclei or the activity. 'The radioactivity halves' is not credited.",
      "When working with half-lives, 'two half-lives' must be stated, not just the number 2.",
      "The unit of activity is the becquerel (Bq), not the sievert.",
      "Irradiation is exposure to radiation (the object does not become radioactive); contamination is radioactive atoms getting on or into something. 'Inside versus outside the body' is not credited.",
      "Ionisation happens to atoms; 'ionises cells' is wrong. Damage to cells or tissue and cancer are credited.",
      "Precautions must be specific (tongs, distance, shielding, limiting exposure time). 'Hazmat suit', 'PPE' and 'protective clothing' are not credited. Burying waste is credited; 'keep it away from people' is not.",
      "Alpha is stopped by paper, beta by a few millimetres of aluminium (unqualified 'foil' is not enough), gamma is reduced by thick lead.",
      "Man-made background sources include medical X-rays and nuclear accidents or weapons tests; radon and cosmic rays are natural.",
    ],
  },
  {
    topic: "Atomic models and the alpha scattering experiment",
    match: /plum pudding|nuclear model|alpha (particle )?scattering|gold foil|rutherford|bohr|model of the atom|electron (shell|energy level|orbit)|nucleus/i,
    notes: [
      "Alpha particles are deflected because they are repelled by the positively charged nucleus (a force or field must be mentioned). Colliding with the nucleus or with electrons is not credited.",
      "Most of the atom's mass is concentrated in the nucleus.",
      "Bohr's model added electrons at specific distances (energy levels); the nuclear model already had a nucleus.",
      "Electrons move to a higher level by absorbing electromagnetic radiation and to a lower level by emitting it; reversing these is a physics error.",
    ],
  },
  {
    topic: "Nuclear fission and fusion",
    match: /fission|fusion|chain reaction|uranium|plutonium|nuclear (fuel|reactor|power)/i,
    notes: [
      "Fission: a neutron is absorbed by a uranium-235 nucleus, which becomes unstable and splits into two smaller (daughter) nuclei, releasing neutrons and energy. 'Atoms' for 'nuclei' and 'it splits' without the products lose marks.",
      "Fusion: two light nuclei join to form a heavier nucleus and some mass is converted to energy. 'Collide' is not enough for 'join'.",
      "An uncontrolled chain reaction can cause a nuclear explosion; 'explosion' alone is not credited.",
    ],
  },
  {
    topic: "Working with numbers and graphs",
    match: /percentage|standard form|significant figure|gradient|tangent|proportional|rate of|calculate|show that/i,
    notes: [
      "Percentage change is the difference divided by the original value, times 100.",
      "Inverse proportion means the product stays constant; 'one goes up and the other goes down' is not enough.",
      "A rate from a curved graph needs a tangent.",
      "Truncating instead of rounding loses the answer mark; significant figures only cost a mark when the question tests them.",
    ],
  },
];

/** Most notes added to one question, and from one topic, so the guidance stays short and on point. */
export const MAX_NOTES_PER_QUESTION = 6;
export const MAX_NOTES_PER_TOPIC = 3;

/**
 * The examiner notes for one question of `paper`: none unless the paper is AQA physics
 * (examinerNotesApply). Each topic is scored by how often its words appear in the
 * question's wording, mark scheme and topic; topics scoring at least half the best score are used,
 * best first, up to MAX_NOTES_PER_TOPIC notes each (a topic's notes are listed most important first)
 * and MAX_NOTES_PER_QUESTION in all. A passing mention ("alpha particle" in a radiation question) does
 * not pull in a weaker topic. Deterministic.
 */
export function examinerNotesFor(q: { question_text?: string | null; mark_scheme?: string | null; topic?: string | null }, paper: NotesPaper | null | undefined): string[] {
  if (!examinerNotesApply(paper)) return [];
  const text = [q.topic, q.question_text, q.mark_scheme].filter(Boolean).join("\n");
  if (!text.trim()) return [];
  const scored = TOPIC_NOTES.map((t, i) => {
    const re = new RegExp(t.match.source, `${t.match.flags.replace("g", "")}g`);
    return { t, i, hits: (text.match(re) ?? []).length };
  }).filter((x) => x.hits > 0).sort((a, b) => b.hits - a.hits || a.i - b.i);
  const best = scored[0]?.hits ?? 0;
  const out: string[] = [];
  for (const { t, hits } of scored) {
    if (hits * 2 < best) break;
    for (const n of t.notes.slice(0, MAX_NOTES_PER_TOPIC)) if (out.length < MAX_NOTES_PER_QUESTION && !out.includes(n)) out.push(n);
  }
  return out;
}
