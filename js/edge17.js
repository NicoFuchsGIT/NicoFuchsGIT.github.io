// TU Wien Racing edge17: Formula-Student-Elektroauto mit Aeropaket und Driverless-Sensorik, Lackierung
// Schwarz/Orange/Weiß. Entsteht ganz im Code (kein Modell-Download). Nase zeigt nach +Z, Maße in Metern
// (Radstand 1,53 m, Spur 1,22/1,18 m), geschätzt nach einem typischen FS-Auto.
// Sparsam beim Zeichnen: Alle Teile landen in fünf Meshes (= fünf Draw Calls). Einfarbige Teile tragen ihre Farbe
// als Vertex-Farbe, alles Lackierte teilt sich eine Textur (ATLAS).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const BLACK = 0x161618, SOFT = 0x1b1b1e, ORANGE = 0xf26b1d, WHITE = 0xf4f4f2, STEEL = 0xa2a3a8, GRAPHITE = 0x6a6b71;
const CSS_BLACK = '#161618', CSS_ORANGE = '#f26b1d', CSS_WHITE = '#f4f4f2';
const AXLE = 0.765, TIRE_R = 0.207;
const SIDES = [-1, 1];

// Rumpf: [z, Mitte x, halbe Breite, unten, breiteste Stelle, oben, Eckigkeit], von hinten nach vorne
const BODY = [
    [-1.02, 0, 0.105, 0.17, 0.25, 0.33, 2.2],
    [-0.85, 0, 0.170, 0.12, 0.26, 0.405, 2.4],
    [-0.65, 0, 0.245, 0.08, 0.27, 0.495, 2.6],
    [-0.45, 0, 0.300, 0.07, 0.28, 0.545, 2.7],
    [-0.20, 0, 0.318, 0.07, 0.28, 0.535, 2.7],
    [0.10, 0, 0.312, 0.07, 0.28, 0.550, 2.7],
    [0.32, 0, 0.280, 0.075, 0.27, 0.605, 2.6],
    [0.42, 0, 0.258, 0.08, 0.265, 0.590, 2.5],
    [0.60, 0, 0.218, 0.09, 0.255, 0.515, 2.4],
    [0.80, 0, 0.180, 0.105, 0.24, 0.440, 2.3],
    [1.00, 0, 0.148, 0.12, 0.225, 0.370, 2.2],
    [1.20, 0, 0.115, 0.14, 0.215, 0.305, 2.1],
    [1.38, 0, 0.080, 0.16, 0.205, 0.250, 2.0],
];
const REAR = BODY[0][0], NOSE = BODY.at(-1)[0];
const COCKPIT = [-0.40, 0.33]; // Öffnung von/bis z

// Seitenkasten, vorne breit mit Kühlereinlass, hinten zum Rumpf eingezogen
const POD = [
    [-0.58, 0.255, 0.050, 0.075, 0.13, 0.180, 2.4],
    [-0.42, 0.310, 0.105, 0.065, 0.15, 0.255, 2.8],
    [-0.18, 0.365, 0.160, 0.060, 0.18, 0.330, 3.2],
    [0.10, 0.392, 0.176, 0.060, 0.20, 0.372, 3.6],
    [0.30, 0.398, 0.168, 0.068, 0.21, 0.380, 3.8],
    [0.39, 0.398, 0.156, 0.085, 0.215, 0.362, 3.8],
];

// Lackierung: ein Canvas für Rumpf, beide Seitenkästen und Heckflügel-Endplatte. Bereiche [x, y, Breite, Höhe] in Pixeln
const ATLAS = { w: 2048, h: 1024, body: [0, 0, 2048, 640], pod: { 1: [0, 640, 768, 384], '-1': [768, 640, 768, 384] }, plate: [1536, 640, 512, 384] };
const PLATE = { z0: -1.30, z1: -0.70, y0: 0.64, y1: 1.18 }; // Ausschnitt der Endplatte, den `plate` zeigt
// 4 px Rand, damit in den Mipmaps nichts aus dem Nachbarbereich durchscheint
const atlasUv = ([x, y, w, h], u, v) => [(x + 4 + u * (w - 8)) / ATLAS.w, 1 - (y + 4 + (1 - v) * (h - 8)) / ATLAS.h];

export function edge17() {
    const parts = { livery: [], paint: [], matte: [], metal: [], light: [] };
    // Teil einsortieren; `color` nur bei einfarbigen Teilen, `livery` bringt eigene UVs mit
    const add = (kind, geo, color) => {
        for (const name of Object.keys(geo.attributes)) {
            if (name !== 'position' && name !== 'normal' && !(name === 'uv' && kind === 'livery')) geo.deleteAttribute(name);
        }
        const count = geo.attributes.position.count;
        if (!geo.index) geo.setIndex(new THREE.BufferAttribute(Uint16Array.from({ length: count }, (_, i) => i), 1));
        if (kind !== 'livery') {
            const rgb = new Float32Array(count * 3), c = new THREE.Color(color);
            for (let i = 0; i < count; i++) c.toArray(rgb, i * 3);
            geo.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
        }
        parts[kind].push(geo);
    };

    monocoque(add);
    cockpit(add);
    for (const s of SIDES) sidepod(add, s);
    floor(add);
    frontWing(add);
    rearWing(add);
    sensors(add);
    suspension(add);
    wheels(add);

    const gloss = { roughness: 0.14, metalness: 0 };
    const materials = {
        livery: new THREE.MeshStandardMaterial({ map: liveryTexture(), ...gloss }),
        paint: new THREE.MeshStandardMaterial({ vertexColors: true, ...gloss }),
        matte: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }),
        metal: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.75 }),
        light: new THREE.MeshBasicMaterial({ vertexColors: true }),
    };
    const car = new THREE.Group();
    for (const [kind, geos] of Object.entries(parts)) {
        car.add(new THREE.Mesh(mergeGeometries(geos), materials[kind]));
        for (const geo of geos) geo.dispose();
    }
    return car;
}

// ---- Baugruppen ----

// Halbe Breite der Cockpit-Öffnung bei z, vorne etwas schmaler; 0 außerhalb
function opening(z) {
    const [z0, z1] = COCKPIT;
    const k = (2 * z - z0 - z1) / (z1 - z0);
    return Math.abs(k) >= 1 ? 0 : (0.205 - 0.025 * k) * (1 - Math.abs(k) ** 2.8) ** 0.5;
}

function monocoque(add) {
    // Ringe an den Enden jedes Abschnitts dichter: Dort beginnt die Öffnung bzw. rundet sich die Nase
    const steps = (from, to, n) => Array.from({ length: n }, (_, k) => (from + to) / 2 + (from - to) / 2 * Math.cos((k / n) * Math.PI));
    const [z0, z1] = COCKPIT;
    const zs = [...steps(NOSE, z1, 20), ...steps(z1, z0, 20), ...steps(z0, REAR, 12), REAR];
    const { geo, edge } = hull(BODY, zs, {
        nr: 20, front: 0.075, rear: 0.03, open: opening,
        uv: (z, h, s) => atlasUv(ATLAS.body, (NOSE - z) / (NOSE - REAR), s > 0 ? h / 2 : 1 - h / 2),
    });
    add('livery', geo);

    // Cockpit-Wanne: von der Öffnung innen hinunter zum Boden, dazu der weiße Rand
    const rim = edge.filter(([, , z]) => z <= z1 && z >= z0);
    add('matte', skin(rim.map(([x, y, z]) => {
        const half = [[1, 0], [0.99, 0.06], [0.95, 0.22], [0.85, 0.34], [0.5, 0.39]].map(([k, d]) => [x * k, y - d, z]);
        return [...half, [0, y - 0.395, z], ...half.map((p) => [-p[0], p[1], p[2]]).reverse()];
    })), SOFT);
    const loop = [...rim, ...rim.slice(1, -1).reverse().map(([x, y, z]) => [-x, y, z])];
    add('paint', new THREE.TubeGeometry(new THREE.CatmullRomCurve3(loop.map((p) => new THREE.Vector3(...p)), true), 64, 0.0085, 6, true), WHITE);
}

function cockpit(add) {
    // Sitz und Kopfstütze: gepolsterte Kissen
    add('matte', cushion(0.17, 0.05, 0.5).rotateX(-1.05).translate(0, 0.36, -0.25), 0x232327);
    add('matte', cushion(0.125, 0.085, 0.07).translate(0, 0.745, -0.375), 0x232327);
    add('paint', cushion(0.135, 0.095, 0.03).translate(0, 0.745, -0.42), ORANGE);
    for (const s of SIDES) add('paint', plate(band([[-0.43, 0.66], [-0.375, 0.635], [-0.33, 0.57], [-0.19, 0.31]], 0.008), 0.045, s * 0.075), ORANGE); // Gurte

    // Überrollbügel mit Streben nach hinten und Querrohr für Kopfstütze und Gurte
    const hoop = [[-0.262, 0.40, -0.44], [-0.252, 0.84, -0.44], [-0.15, 1.07, -0.44]];
    add('paint', pipe([...hoop, ...hoop.map(([x, y, z]) => [-x, y, z]).reverse()], 0.09, 0.0145, 40), BLACK);
    add('paint', rod([-0.255, 0.7, -0.44], [0.255, 0.7, -0.44], 0.011), BLACK);
    for (const s of SIDES) add('paint', rod([s * 0.19, 0.985, -0.445], [s * 0.15, 0.43, -0.82], 0.011), BLACK);

    // Lenkrad: Griffrahmen, Carbonplatte mit Display zum Fahrer, orange Schaltwippen auf der Rückseite
    const wheel = (geo) => geo.rotateX(0.42).translate(0, 0.555, 0.17);
    const frame = outline([[-0.128, 0.052], [0.128, 0.052], [0.118, -0.078], [-0.118, -0.078]], 0.045).getSpacedPoints(28).slice(1);
    add('matte', wheel(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(frame.map((p) => new THREE.Vector3(p.x, p.y, 0)), true), 36, 0.0125, 7, true)), 0x232327);
    add('paint', wheel(extrude(outline([[-0.118, 0.035], [0.118, 0.035], [0.06, -0.075], [-0.06, -0.075]], 0.02), 0.014).translate(0, 0, -0.007)), BLACK);
    add('light', wheel(new THREE.PlaneGeometry(0.07, 0.042).rotateY(Math.PI).translate(0, -0.005, -0.0085)), 0xcfe3ff);
    for (const s of SIDES) add('paint', wheel(new THREE.BoxGeometry(0.04, 0.05, 0.005).translate(s * 0.085, -0.01, 0.022)), ORANGE);
    add('metal', wheel(rod([0, -0.01, 0], [0, -0.01, 0.16], 0.014)), GRAPHITE);
}

function sidepod(add, s) {
    const zs = Array.from({ length: 19 }, (_, k) => 0.39 - 0.97 * (k / 18) ** 1.15);
    const region = ATLAS.pod[s];
    const { geo } = hull(POD, zs, {
        nr: 14, rear: 0.03, side: s,
        // Von außen gelesen läuft die Schrift rechts (+x) gegen die Fahrtrichtung, links mit ihr
        uv: (z, h) => atlasUv(region, s > 0 ? (0.39 - z) / 0.97 : (z + 0.58) / 0.97, h),
    });
    add('livery', geo);

    // Einlass: orange Lippe, dunkler Schacht, Kühlergitter
    const [, cx, , , cy] = POD.at(-1);
    const mouth = (k, z) => {
        const half = halfRing(POD.at(-1).slice(1), 14).pts;
        const ring = [...half, ...half.slice(0, -1).map(([x, y]) => [-x, y]).reverse()];
        return ring.map(([x, y]) => [s * cx + x * k, cy + (y - cy) * k, z]);
    };
    add('paint', skin([mouth(0.86, 0.394), mouth(0.93, 0.402), mouth(1, 0.39)]), ORANGE);
    add('matte', skin([mouth(0.82, 0.30), mouth(0.86, 0.394)]), 0x0c0c0d);
    add('matte', new THREE.PlaneGeometry(0.27, 0.23).translate(s * cx, 0.22, 0.31), 0x0c0c0d);
    for (let k = 0; k < 6; k++) add('metal', new THREE.BoxGeometry(0.26, 0.005, 0.01).translate(s * cx, 0.125 + k * 0.036, 0.318), GRAPHITE);
}

function floor(add) {
    // Unterboden: Umriss von oben (x, z), rechts vorgegeben, links gespiegelt
    const right = [[0.26, 0.52], [0.5, 0.47], [0.63, 0.33], [0.63, -0.42], [0.47, -0.56], [0.47, -0.74]];
    const plan = outline([...right, ...right.map(([x, z]) => [-x, z]).reverse()], 0.04);
    add('paint', extrude(plan, 0.012).rotateX(Math.PI / 2).translate(0, 0.05, 0), BLACK);
    for (const s of SIDES) {
        add('paint', plate([[0.32, 0.038], [0.27, 0.085], [-0.36, 0.062], [-0.41, 0.038]], 0.006, s * 0.63), ORANGE); // Kante
    }
    // Diffusor mit Leitblechen
    const ramp = Array.from({ length: 8 }, (_, k) => [-0.72 - 0.4 * k / 7, 0.044 + 0.16 * (k / 7) ** 1.7]);
    add('paint', plate(band(ramp, 0.01), 0.94, 0), BLACK);
    for (const x of [-0.47, -0.3, -0.13, 0.13, 0.3, 0.47]) add('paint', plate([...ramp, [-1.12, 0.13], [-1.0, 0.04]], 0.006, x), BLACK);
}

function frontWing(add) {
    const both = (list) => [...list, ...list.filter(([x]) => x).map(([x, ...rest]) => [-x, ...rest])];
    // Hauptblatt über die ganze Breite, unter der Nase angehoben; je Seite zwei Klappen mit Spalt
    add('paint', wing(both([[0.68, 0.072, 1.53, 0.3, 5], [0.34, 0.072, 1.53, 0.3, 5], [0.16, 0.088, 1.52, 0.27, 3], [0, 0.094, 1.515, 0.26, 2]]), 0.07), BLACK);
    for (const s of SIDES) {
        add('paint', wing([[s * 0.68, 0.122, 1.258, 0.17, 30], [s * 0.4, 0.122, 1.256, 0.165, 29], [s * 0.17, 0.118, 1.25, 0.13, 20]], 0.09), BLACK);
        add('paint', wing([[s * 0.68, 0.226, 1.128, 0.12, 52], [s * 0.45, 0.224, 1.128, 0.115, 50], [s * 0.24, 0.205, 1.14, 0.08, 36]], 0.09), ORANGE);
        add('paint', plate(outline([[1.275, 0.108], [1.1, 0.13], [1.07, 0.235], [1.13, 0.24]], 0.012), 0.004, s * 0.17), BLACK);
        // Endplatte mit Fußplatte, Halter an der Nase
        add('paint', plate(outline([[1.565, 0.028], [1.035, 0.028], [1.03, 0.30], [1.10, 0.345], [1.30, 0.265], [1.555, 0.12]], 0.035), 0.007, s * 0.684), ORANGE);
        add('paint', plate(outline([[1.565, 0.028], [1.035, 0.028], [1.035, 0.055], [1.565, 0.055]], 0.008), 0.011, s * 0.684), WHITE);
        add('paint', new THREE.BoxGeometry(0.05, 0.006, 0.44).translate(s * 0.695, 0.027, 1.28), BLACK);
        add('paint', plate([[1.45, 0.095], [1.30, 0.09], [1.18, 0.19], [1.32, 0.20]], 0.006, s * 0.06), BLACK);
    }
}

function rearWing(add) {
    const span = (y, z, chord, angle) => [[0.49, y, z, chord, angle], [-0.49, y, z, chord, angle]];
    add('paint', wing(span(0.87, -0.76, 0.33, 9), 0.1), BLACK);
    add('paint', wing(span(0.965, -1.07, 0.165, 40), 0.1), BLACK);
    add('paint', wing(span(1.082, -1.185, 0.1, 64), 0.08), ORANGE);
    const { z0, z1, y0, y1 } = PLATE;
    for (const s of SIDES) {
        const shape = outline([[-0.71, 1.17], [-1.29, 1.17], [-1.29, 0.72], [-1.17, 0.655], [-0.71, 0.83]], 0.045);
        for (const y of [0.735, 0.77, 0.805]) shape.holes.push(outline([[-1.26, y], [-1.26, y + 0.014], [-1.13, y + 0.026], [-1.13, y + 0.012]], 0.005));
        const geo = plate(shape, 0.009, s * 0.495);
        // Schrift nur außen, von dort lesbar; Innenseite und Kanten einfarbig (Punkt im orangen Feld)
        const { position, normal, uv } = geo.attributes;
        for (let i = 0; i < uv.count; i++) {
            const u = (position.getZ(i) - z0) / (z1 - z0), v = (position.getY(i) - y0) / (y1 - y0);
            const outside = normal.getX(i) * s > 0.9;
            uv.setXY(i, ...atlasUv(ATLAS.plate, ...(outside ? [s > 0 ? 1 - u : u, v] : [0.5, 0.94])));
        }
        add('livery', geo);
        // Schwanenhals: hält das Hauptblatt von oben, dazu eine Strebe vom Überrollbügel
        add('paint', plate(outline([[-0.77, 0.42], [-0.69, 0.80], [-0.695, 0.91], [-0.76, 0.955], [-0.86, 0.94], [-0.97, 0.893],
            [-0.97, 0.873], [-0.80, 0.875], [-0.765, 0.885], [-0.742, 0.86], [-0.755, 0.78], [-0.89, 0.38]], 0.02), 0.012, s * 0.15), BLACK);
        add('paint', rod([s * 0.15, 1.02, -0.445], [s * 0.15, 0.935, -0.74], 0.008), BLACK);
    }
}

// Driverless: LiDAR auf dem Frontflügel, Stereokamera auf dem Bügel. Dazu Statusleuchte (TSAL) und Bremslicht
function sensors(add) {
    add('metal', new THREE.CylinderGeometry(0.043, 0.046, 0.03, 24).translate(0, 0.118, 1.455), GRAPHITE);
    add('paint', new THREE.CylinderGeometry(0.041, 0.041, 0.034, 24).translate(0, 0.15, 1.455), 0x08080a);
    add('paint', new THREE.CylinderGeometry(0.038, 0.043, 0.012, 24).translate(0, 0.173, 1.455), ORANGE);
    add('paint', cushion(0.1, 0.026, 0.055).translate(0, 1.112, -0.43), BLACK);
    for (const s of SIDES) {
        add('metal', new THREE.CylinderGeometry(0.017, 0.017, 0.012, 16).rotateX(Math.PI / 2).translate(s * 0.058, 1.112, -0.402), GRAPHITE);
        add('paint', new THREE.CircleGeometry(0.012, 12).translate(s * 0.058, 1.112, -0.3955), 0x0b1220);
    }
    add('light', new THREE.CylinderGeometry(0.014, 0.014, 0.026, 12).translate(0, 1.043, -0.44), 0x2fd467);
    add('light', new THREE.BoxGeometry(0.13, 0.018, 0.012).translate(0, 0.30, -1.022), 0xe3231b);
}

// Doppelquerlenker, Pushrods, Spurstangen, hinten Antriebswellen
function suspension(add) {
    for (const [z, track] of [[AXLE, 1.22], [-AXLE, 1.18]]) for (const s of SIDES) {
        const inner = s * (z > 0 ? 0.13 : 0.17), up = s * (track / 2 - 0.075);
        for (const [y0, y1] of [[0.14, 0.115], [0.325, 0.295]]) for (const dz of [-0.14, 0.14]) {
            add('paint', rod([inner, y0, z + dz], [up, y1, z], 0.0078), BLACK);
        }
        add('metal', rod([up, 0.135, z], [s * 0.12, z > 0 ? 0.42 : 0.43, z], 0.007), STEEL);
        add('metal', rod([inner, 0.19, z - Math.sign(z) * 0.17], [up, 0.18, z - Math.sign(z) * 0.075], 0.006), STEEL);
        add('metal', plate(outline([[z + 0.03, 0.095], [z + 0.045, 0.2], [z + 0.025, 0.315], [z - 0.025, 0.315], [z - 0.05, 0.2], [z - 0.03, 0.095]], 0.012), 0.03, up), GRAPHITE);
        if (z < 0) add('metal', rod([inner, 0.24, z], [up, TIRE_R, z], 0.013), STEEL);
    }
}

// 10-Zoll-Räder: ein Rad (Außenseite +x) bauen, viermal aufstellen. Vorne leicht eingeschlagen
function wheels(add) {
    const lathe = (profile, seg = 40) => new THREE.LatheGeometry(profile.map(([r, x]) => new THREE.Vector2(r, x)), seg).rotateZ(-Math.PI / 2);
    const half = [[0.2075, 0], [0.2065, 0.045], [0.202, 0.073], [0.192, 0.091], [0.176, 0.1], [0.152, 0.1], [0.13, 0.092]];
    const axis = (geo) => geo.rotateZ(-Math.PI / 2); // Zylinder längs y -> längs x

    // Felgenstern: Scheibe mit zehn Fenstern
    const at = (r, a) => [r * Math.cos(a), r * Math.sin(a)];
    const star = polygon(Array.from({ length: 40 }, (_, k) => at(0.118, k * Math.PI / 20)));
    for (let k = 0; k < 10; k++) {
        const a = (k + 0.5) * Math.PI / 5, wide = k % 2 ? 0.02 : -0.02; // paarweise zusammengerückt
        star.holes.push(polygon([at(0.045, a - 0.17), at(0.11, a - 0.25 + wide), at(0.11, a + 0.25 + wide), at(0.045, a + 0.17)]));
    }
    const wheel = [
        ['matte', lathe([...half.slice(1).map(([r, x]) => [r, -x]).reverse(), ...half]), SOFT],
        ['metal', lathe([[0.13, 0.093], [0.122, 0.095], [0.118, 0.07], [0.115, -0.09]]), GRAPHITE],
        ['paint', new THREE.TorusGeometry(0.127, 0.0042, 4, 40).rotateY(Math.PI / 2).translate(0.094, 0, 0), ORANGE],
        ['metal', extrude(star, 0.014).rotateY(Math.PI / 2).translate(0.052, 0, 0), GRAPHITE],
        ['metal', axis(new THREE.CylinderGeometry(0.026, 0.036, 0.016, 20)).translate(0.073, 0, 0), STEEL],
        ['paint', axis(new THREE.CylinderGeometry(0.017, 0.02, 0.022, 6)).translate(0.088, 0, 0), ORANGE],
        ['metal', axis(new THREE.CylinderGeometry(0.092, 0.092, 0.006, 32)).translate(0.012, 0, 0), STEEL], // Bremsscheibe
        ['paint', new THREE.BoxGeometry(0.036, 0.075, 0.04).translate(0.012, 0, 0.085).rotateX(0.6), ORANGE], // Bremssattel
    ];
    for (const [z, track] of [[AXLE, 1.22], [-AXLE, 1.18]]) for (const s of SIDES) {
        for (const [kind, geo, color] of wheel) {
            add(kind, geo.clone().rotateY((s < 0 ? Math.PI : 0) + (z > 0 ? 0.15 : 0)).translate(s * track / 2, TIRE_R, z), color);
        }
    }
    for (const [, geo] of wheel) geo.dispose();
}

// ---- Formen ----

// Fläche zwischen Ringen aus Punkten [x, y, z], alle gleich lang. Außen ist (Ring zu Ring) × (Punkt zu Punkt)
function skin(rings, uv) {
    const n = rings[0].length, idx = [];
    for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < n - 1; j++) {
        const a = i * n + j, b = a + n;
        idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(rings.flat(2), 3));
    if (uv) geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
}

// Rechte Hälfte eines Querschnitts (Superellipse, oben und unten verschieden hoch) von unten nach oben, Punkte mit
// gleichem Abstand. `open`: oben nur bis zu dieser halben Breite. Liefert auch die Höhe `h` am Umfang (0 unten, 1 oben)
function halfRing([, w, yb, ym, yt, n], count, open = 0) {
    const steps = 40, raw = [], at = [0];
    for (let k = 0; k <= steps; k++) {
        const t = (k / steps - 0.5) * Math.PI, sn = Math.sin(t);
        const y = Math.abs(sn) ** (2 / n) * (sn > 0 ? yt - ym : yb - ym);
        raw.push([k % steps ? Math.cos(t) ** (2 / n) * w : 0, ym + y]);
        if (k) at.push(at[k - 1] + Math.hypot(raw[k][0] - raw[k - 1][0], raw[k][1] - raw[k - 1][1]));
    }
    let end = at[steps];
    if (open > 0) {
        let k = steps;
        while (raw[k - 1][0] < open) k--;
        end = THREE.MathUtils.mapLinear(open, raw[k][0], raw[k - 1][0], at[k], at[k - 1]);
    }
    const pts = [], h = [];
    for (let j = 0, k = 1; j <= count; j++) {
        const d = end * j / count;
        while (k < steps && at[k] < d) k++;
        const f = at[k] > at[k - 1] ? (d - at[k - 1]) / (at[k] - at[k - 1]) : 0;
        pts.push([0, 1].map((c) => raw[k - 1][c] + (raw[k][c] - raw[k - 1][c]) * f));
        h.push(at[steps] ? d / at[steps] : 0);
    }
    return { pts, h };
}

// Glatter Körper entlang z durch die Querschnitte in `table`. `zs`: Ringe von vorne nach hinten, `nr`: Punkte je
// Hälfte, `front`/`rear`: Länge der Rundung an den Enden, `open(z)`: halbe Breite einer Öffnung oben, `side`: -1
// spiegelt die Mitte auf die andere Seite, `uv(z, h, s)`. Liefert auch die rechte Kante der Öffnung (`edge`).
function hull(table, zs, { nr, front = 0, rear = 0, open = () => 0, side = 1, uv = () => [0, 0] }) {
    const curve = new THREE.CubicInterpolant(table.map((r) => r[0]), table.flatMap((r) => r.slice(1)), table[0].length - 1);
    const zFront = zs[0], zRear = zs.at(-1), edge = [], cuts = [];
    for (const z of zs) {
        const cut = [...curve.evaluate(z)];
        const k = front && z > zFront - front ? (z - zFront + front) / front : rear && z < zRear + rear ? (zRear + rear - z) / rear : 0;
        const shrink = Math.sqrt(Math.max(0, 1 - k * k));
        cut[1] *= shrink;
        cut[2] = cut[3] + (cut[2] - cut[3]) * shrink;
        cut[4] = cut[3] + (cut[4] - cut[3]) * shrink;
        const ring = halfRing(cut, nr, open(z));
        cuts.push({ z, cx: cut[0] * side, ...ring });
        edge.push([...ring.pts.at(-1), z]);
    }
    const halves = [1, -1].map((s) => {
        const list = s > 0 ? cuts : [...cuts].reverse(); // umgekehrte Reihenfolge dreht die gespiegelte Hälfte nach außen
        const geo = skin(list.map(({ z, cx, pts }) => pts.map(([x, y]) => [cx + s * x, y, z])),
            list.flatMap(({ z, h }) => h.flatMap((v) => uv(z, v, s))));
        // An der Naht oben und unten zeigt die Normale nicht zur Seite, sonst sieht man dort einen Knick
        const normal = geo.attributes.normal, v = new THREE.Vector3();
        list.forEach(({ pts }, i) => pts.forEach(([x], j) => {
            if (x > 1e-4) return;
            const at = i * pts.length + j;
            v.fromBufferAttribute(normal, at).setX(0).normalize();
            normal.setXYZ(at, v.x, v.y, v.z);
        }));
        return geo;
    });
    return { geo: mergeGeometries(halves), edge };
}

// Kissen: weich gerundeter Quader (halbe Breite, halbe Höhe, Tiefe), mittig um den Ursprung
function cushion(w, h, depth) {
    const d = depth / 2, r = Math.min(d, 0.03);
    const zs = [1, 0.92, 0.7, 0.35, 0].map((k) => d - r + r * k);
    return hull([-d, -d / 3, d / 3, d].map((z) => [z, 0, w, -h, 0, h, 3.2]), [...zs, ...zs.map((z) => -z).reverse()], { nr: 12, front: r, rear: r }).geo;
}

// Flügelelement mit gewölbtem Profil (Saugseite unten). `stations`: [x, y, z der Vorderkante, Tiefe, Anstellwinkel in Grad]
function wing(stations, camber) {
    const n = 11, profile = [];
    for (let k = -n; k <= n; k++) {
        const c = 1 - Math.cos((Math.abs(k) / n) * Math.PI / 2); // Punkte zur Vorderkante hin dichter
        const thick = 0.6 * (0.2969 * Math.sqrt(c) - 0.126 * c - 0.3516 * c ** 2 + 0.2843 * c ** 3 - 0.1036 * c ** 4);
        profile.push([c, -4 * camber * c * (1 - c) + Math.sign(k) * thick]);
    }
    return skin([...stations].sort((a, b) => a[0] - b[0]).map(([x, y, z, chord, angle]) => {
        const cos = Math.cos(THREE.MathUtils.degToRad(angle)) * chord, sin = Math.sin(THREE.MathUtils.degToRad(angle)) * chord;
        return profile.map(([c, t]) => [x, y + c * sin + t * cos, z - c * cos + t * sin]);
    }));
}

// Vieleck mit gerundeten Ecken
function outline(points, r) {
    const shape = new THREE.Shape();
    const pts = points.map((p) => new THREE.Vector2(...p));
    pts.forEach((p, i) => {
        const toward = (q) => { const d = q.clone().sub(p); return p.clone().addScaledVector(d, Math.min(0.45, r / d.length())); };
        const a = toward(pts.at(i - 1)), b = toward(pts[(i + 1) % pts.length]);
        shape[i ? 'lineTo' : 'moveTo'](a.x, a.y);
        shape.quadraticCurveTo(p.x, p.y, b.x, b.y);
    });
    shape.closePath();
    return shape;
}

const polygon = (points) => new THREE.Shape(points.map((p) => new THREE.Vector2(...p)));
const extrude = (shape, depth) => new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 4 });

// Platte aus einem Seitenprofil in (z, y), Dicke quer zur Fahrtrichtung, mittig bei x
function plate(profile, thickness, x) {
    return extrude(Array.isArray(profile) ? polygon(profile) : profile, thickness).rotateY(-Math.PI / 2).translate(x + thickness / 2, 0, 0);
}

// Linienzug zu einem Streifen der Dicke t machen (Profil für `plate`)
function band(points, t) {
    const side = (d) => points.map(([x, y], i) => {
        const [ax, ay] = points[Math.max(0, i - 1)], [bx, by] = points[Math.min(points.length - 1, i + 1)];
        const len = Math.hypot(bx - ax, by - ay);
        return [x - (by - ay) / len * d, y + (bx - ax) / len * d];
    });
    return [...side(t / 2), ...side(-t / 2).reverse()];
}

// Stab zwischen zwei Punkten
function rod(a, b, r) {
    const va = new THREE.Vector3(...a), dir = new THREE.Vector3(...b).sub(va), len = dir.length();
    return new THREE.CylinderGeometry(r, r, len, 8, 1, true).translate(0, len / 2, 0)
        .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.divideScalar(len)))
        .translate(...a);
}

// Gebogenes Rohr durch die Punkte, Ecken mit Biegeradius
function pipe(points, bend, r, seg) {
    const pts = points.map((p) => new THREE.Vector3(...p));
    const path = new THREE.CurvePath();
    let from = pts[0];
    for (let i = 1; i < pts.length - 1; i++) {
        const p = pts[i], a = p.clone().lerp(pts[i - 1], Math.min(0.45, bend / p.distanceTo(pts[i - 1])));
        const b = p.clone().lerp(pts[i + 1], Math.min(0.45, bend / p.distanceTo(pts[i + 1])));
        path.add(new THREE.LineCurve3(from, a));
        path.add(new THREE.QuadraticBezierCurve3(a, p, b));
        from = b;
    }
    path.add(new THREE.LineCurve3(from, pts.at(-1)));
    return new THREE.TubeGeometry(path, seg, r, 8);
}

// ---- Lackierung ----

function liveryTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = ATLAS.w;
    canvas.height = ATLAS.h;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = CSS_BLACK;
    ctx.fillRect(0, 0, ATLAS.w, ATLAS.h);
    const text = (str, x, y, size, color, align = 'left', weight = 900) => {
        ctx.font = `italic ${weight} ${size}px Helvetica, Arial, sans-serif`;
        ctx.textAlign = align;
        ctx.fillStyle = color;
        ctx.fillText(str, x, y);
    };

    // Rumpf in (z, h): orange Nase, die als Streifen über die Schulter nach hinten ausläuft, darunter eine weiße Linie.
    // Die Mitte des Bereichs ist die Oberkante des Autos, beide Seiten sind gespiegelt.
    const [, , W, H] = ATLAS.body, kz = W / (NOSE - REAR);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    ctx.clip();
    for (const s of SIDES) {
        ctx.setTransform(-kz, 0, 0, -s * H / 2, NOSE * kz, H / 2 + s * H / 2);
        for (const [color, d] of [[CSS_WHITE, 0.024], [CSS_ORANGE, 0]]) {
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.moveTo(1.5, 1);
            ctx.lineTo(1.5, -0.1);
            ctx.lineTo(1.24 - d, -0.1);
            ctx.bezierCurveTo(1.14 - d, 0.42 - d, 0.86, 0.55 - d, 0.5, 0.575 - d);
            ctx.bezierCurveTo(0.05, 0.605 - d, -0.45, 0.64 - d, -0.94 - d, 0.86 - d);
            ctx.bezierCurveTo(-0.5, 0.74 + d / 2, -0.1, 0.715 + d / 2, 0.2, 0.735 + d / 2);
            ctx.bezierCurveTo(0.42, 0.75 + d / 2, 0.6 - d / 2, 0.86, 0.6 - d / 2, 1);
            ctx.fill();
        }
    }
    // Startnummer auf der Nase, von vorne lesbar
    ctx.setTransform(0, 1, -1.5, 0, (NOSE - 1.04) * kz, H / 2);
    text('41', 0, 0, 118, CSS_WHITE, 'center');
    ctx.restore();

    // Seitenkästen: Startnummer und Schriftzug, unten ein oranger Keil, der nach hinten ausläuft
    for (const s of SIDES) {
        const [x, y, w, h] = ATLAS.pod[s];
        ctx.save();
        ctx.beginPath();
        ctx.rect(x, y, w, h);
        ctx.clip();
        ctx.translate(x, y);
        const nose = (px) => (s > 0 ? px : w - px); // px ab der Vorderkante
        for (const [color, d] of [[CSS_WHITE, 9], [CSS_ORANGE, 0]]) {
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.moveTo(nose(0), h);
            ctx.lineTo(nose(0), 244 - d);
            ctx.bezierCurveTo(nose(260), 240 - d, nose(480), 262 - d, nose(720 + 3 * d), h);
            ctx.fill();
        }
        const left = s > 0 ? 70 : 218;
        text('41', left, 214, 112, CSS_WHITE);
        text('EDGE17', left + 150, 214, 62, CSS_WHITE);
        ctx.restore();
    }

    // Endplatte des Heckflügels
    const [px, py, pw, ph] = ATLAS.plate;
    ctx.fillStyle = CSS_ORANGE;
    ctx.fillRect(px, py, pw, ph);
    text('TU WIEN', px + pw / 2, py + 112, 92, CSS_WHITE, 'center');
    text('RACING', px + pw / 2, py + 188, 92, CSS_WHITE, 'center');

    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    return map;
}
