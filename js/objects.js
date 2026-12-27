// Objekte im Studio (PRD F-10 bis F-15): alles kommt aus content/objects.json.
// Jedes Objekt steht sofort als schlichter Platzhalter da; ist ein `model` (.glb) angegeben, ersetzt es den
// Platzhalter, sobald es geladen ist. Schlägt das Laden fehl, bleibt der Platzhalter stehen (Rückfall, F-14).
import * as THREE from 'three';
import { edge17 } from './edge17.js';
import { addContactShadow, addWallShadow, wallPose } from './studio.js';

export async function loadContent(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: ${res.status}`);
    return res.json();
}

// Baut alle sichtbaren Objekte. `onChange` wird aufgerufen, wenn sich ein Objekt ändert (Modell nachgeladen),
// damit die Kamera ihren Bildausschnitt anpassen und das Studio neu zeichnen kann. `onProgress(fertig, gesamt)`
// meldet jedes Modell, das geladen oder fehlgeschlagen ist (fürs Ladebild); ohne Modelle einmal mit (0, 0).
// `items`: pro Objekt { id, def, group, content, triangles, hit, box, glow } – `content` ist das sichtbare Modell
// (bzw. der Platzhalter), `box` die Weltbox, `glow` der gelbe Schein (F-20).
export function createObjects(scene, renderer, defs, gltfLoader, { onChange, onProgress } = {}) {
    const groups = [];
    const hitTargets = [];
    const items = [];
    const models = defs.filter((def) => def.visible !== false && def.model).length;
    let settled = 0;
    const settle = () => onProgress?.(++settled, models);

    for (const def of defs) {
        if (def.visible === false) continue; // F-15

        const group = new THREE.Group();
        if (def.wall) {
            // Wandobjekt: steht an der Wand, zur Mitte gedreht; `position` und `rotation` gelten hier nicht
            const pose = wallPose(def.wall.angle ?? 0, def.wall.width ?? 1);
            group.position.set(pose.x, 0, pose.z);
            group.rotation.y = pose.rotation;
        } else {
            const [x, z] = def.position ?? [0, 0];
            group.position.set(x, 0, z);
            group.rotation.y = THREE.MathUtils.degToRad(def.rotation ?? 0);
        }
        group.scale.setScalar(def.scale ?? 1);
        group.userData.id = def.id;
        scene.add(group);
        groups.push(group);

        // Unsichtbare Klickfläche um das ganze Objekt, damit auch Klicks durch Netze und Gestelle treffen
        const hit = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ visible: false }));
        hit.userData.id = def.id;
        group.add(hit);
        hitTargets.push(hit);

        const item = { id: def.id, def, group, content: null, triangles: 0, hit, box: new THREE.Box3(), glow: null };
        items.push(item);

        let content = null;
        const localBox = new THREE.Box3(); // Box im Raum der Gruppe
        const show = (next) => {
            if (content) { group.remove(content); dispose(content); } // nur Platzhalter werden ersetzt
            if (item.glow) { scene.remove(item.glow); item.glow.geometry.dispose(); item.glow.material.dispose(); }
            content = item.content = def.wall ? toWall(next) : next;
            item.triangles = 0;
            content.traverse((o) => { if (o.isMesh) item.triangles += (o.geometry.index ?? o.geometry.attributes.position).count / 3; });
            // Inhalt hat hier noch keinen Parent, Welt = lokal
            content.updateMatrixWorld(true);
            localBox.setFromObject(content);
            localBox.getSize(hit.scale);
            localBox.getCenter(hit.position);
            group.add(content);
            group.updateMatrixWorld(true); // Weltlage für Schatten, Schein und Label
            item.box.setFromObject(content);
            item.glow = glow(item.box);
            scene.add(item.glow);
        };
        // Sobald das Objekt so dasteht, wie es bleibt: Schatten backen und Bescheid geben. Der Platzhalter eines
        // Objekts mit Modell bekommt keinen Schatten, er steht nur kurz da, meist noch hinter dem Ladebild.
        const finish = () => {
            addContactShadow(renderer, scene, content);
            if (def.wall) addWallShadow(renderer, scene, content, group, localBox);
            onChange?.();
        };

        show(placeholder(def));
        if (!def.model) { finish(); continue; }
        onChange?.();
        gltfLoader.load(def.model, (gltf) => {
            show(onTable(withDecals(gltf.scene, def.decals), def.table));
            finish();
            settle();
        }, undefined, (err) => {
            console.warn(`${def.id}: Modell nicht geladen, Platzhalter bleibt`, err);
            finish();
            settle();
        });
    }
    if (!models) onProgress?.(0, 0);
    return { groups, hitTargets, items };
}

function dispose(object) {
    object.traverse((o) => {
        if (!o.isMesh) return;
        o.geometry.dispose();
        for (const m of [o.material].flat()) m.dispose();
    });
}

// Gelber Lichtschein auf dem Boden unter dem Objekt (F-20, N-09). Liegt direkt in der Szene, nicht in der
// Objektgruppe, damit er den Bildausschnitt nicht verändert. Sichtbarkeit über `material.opacity`.
let glowTexture = null;
function glow(box) {
    if (!glowTexture) {
        const c = document.createElement('canvas');
        c.width = c.height = 128;
        const g = c.getContext('2d');
        const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
        grad.addColorStop(0, 'rgba(245,196,0,1)');
        grad.addColorStop(0.45, 'rgba(245,196,0,0.55)');
        grad.addColorStop(1, 'rgba(245,196,0,0)');
        g.fillStyle = grad;
        g.fillRect(0, 0, 128, 128);
        glowTexture = new THREE.CanvasTexture(c);
        glowTexture.colorSpace = THREE.SRGBColorSpace;
    }
    const w = (box.max.x - box.min.x) * 1.2 + 0.9;
    const d = (box.max.z - box.min.z) * 1.2 + 0.9;
    const m = new THREE.Mesh(
        new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ map: glowTexture, transparent: true, opacity: 0, depthWrite: false, toneMapped: false })
    );
    m.position.set((box.min.x + box.max.x) / 2, 0.004, (box.min.z + box.max.z) / 2);
    m.renderOrder = 2; // über dem Kontaktschatten
    m.visible = false;
    return m;
}

// ---------------------------------------------------------------------------------------------
// Platzhalter (F-12): schlichte Formen in Studio-Optik, Maße in Metern (vor `scale`)

const mat = (color, roughness = 0.75, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
const LIGHT = 0xf2f2f4;
const GREY = 0xb9b9be;
const DARK = 0x2a2a2d;
const YELLOW = 0xf5c400;

function placeholder(def) {
    switch (def.placeholder) {
        case 'avatar': return avatar(def.avatar);
        case 'suncafe': return sunCafe();
        case 'car': return edge17();
        default: return box();
    }
}

// Modell auf einen Schreibtisch stellen (`table`: Höhe der Tischplatte in Metern vor `scale`), z. B. den
// SunCafe-Monitor. Platte aus hellem Holz auf vier dunklen Stahlbeinen, Modell hinten, Tastatur und Maus davor.
function onTable(model, height) {
    if (!height) return model;
    const g = new THREE.Group();
    model.updateMatrixWorld(true);
    const size = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());
    const w = Math.max(size.x + 0.5, 1.2), d = Math.max(size.z + 0.35, 0.65), t = 0.03;
    const steel = mat(DARK, 0.5, 0.4);
    g.add(mesh(new THREE.BoxGeometry(w, t, d), mat(0xd8c3a0, 0.6), 0, height - t / 2, 0));
    for (const x of [-1, 1]) for (const z of [-1, 1]) {
        g.add(mesh(new THREE.BoxGeometry(0.03, height - t, 0.03), steel, x * (w / 2 - 0.05), (height - t) / 2, z * (d / 2 - 0.05)));
    }
    model.position.set(0, height, -d / 2 + size.z / 2 + 0.05);
    g.add(model);
    g.add(mesh(new THREE.BoxGeometry(0.36, 0.015, 0.12), mat(0xf4f4f6, 0.5), -0.04, height + 0.0075, d / 2 - 0.12));
    const mouse = mesh(new THREE.SphereGeometry(0.03, 16, 8), mat(0xf4f4f6, 0.4), 0.24, height, d / 2 - 0.12);
    mouse.scale.set(0.7, 0.45, 1);
    g.add(mouse);
    return g;
}

// Dünne Auflagen (`decals`: Materialnamen), die knapp vor einer anderen Fläche liegen, z. B. ein Monitorbild
// 0,2 mm vor dem Rahmen: Polygon-Offset zieht sie im Tiefenpuffer nach vorn, damit sie aus der Ferne nicht flackern.
function withDecals(model, names) {
    if (!names?.length) return model;
    model.traverse((o) => {
        for (const m of o.isMesh ? [o.material].flat() : []) {
            if (!names.includes(m.name)) continue;
            m.polygonOffset = true;
            m.polygonOffsetFactor = -2;
            m.polygonOffsetUnits = -4;
        }
    });
    return model;
}

// Wandobjekt an die Wand rücken: Rückseite (kleinstes z) knapp vor die Wand bei z = 0, seitlich mittig.
// Der Abstand von 1,5 cm hält die Rückseite auch bei 16-Bit-Tiefenpuffer vor dem Wandschatten (addWallShadow).
function toWall(model) {
    const g = new THREE.Group();
    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model);
    model.position.x -= (box.min.x + box.max.x) / 2;
    model.position.z -= box.min.z - 0.015;
    g.add(model);
    return g;
}

function mesh(geometry, material, x = 0, y = 0, z = 0) {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(x, y, z);
    return m;
}

function box() {
    const g = new THREE.Group();
    g.add(mesh(new THREE.BoxGeometry(0.8, 0.8, 0.8), mat(GREY), 0, 0.4, 0));
    return g;
}

// Stilisierter Avatar (F-13): Farben und Größe aus `avatar` in der JSON
function avatar(opts = {}) {
    const o = { height: 1.1, skin: '#e0b89a', hair: '#3b2a20', top: '#2b2b2e', bottom: '#4a5160', shoes: '#f2f2f2', ...opts };
    const g = new THREE.Group();
    const s = o.height / 1.8; // gebaut für 1,80 m, dann auf `height` skaliert
    const body = new THREE.Group();
    body.scale.setScalar(s);
    g.add(body);

    const skin = mat(o.skin, 0.6), hair = mat(o.hair, 0.9), top = mat(o.top, 0.85), bottom = mat(o.bottom, 0.85), shoes = mat(o.shoes, 0.6);
    for (const side of [-1, 1]) {
        body.add(mesh(new THREE.BoxGeometry(0.12, 0.08, 0.27), shoes, side * 0.1, 0.04, 0.04));
        body.add(mesh(new THREE.CapsuleGeometry(0.075, 0.68, 6, 12), bottom, side * 0.1, 0.49, 0));
        const arm = mesh(new THREE.CapsuleGeometry(0.055, 0.5, 6, 12), top, side * 0.26, 1.18, 0);
        arm.rotation.z = side * 0.12;
        body.add(arm);
        body.add(mesh(new THREE.SphereGeometry(0.055, 12, 8), skin, side * 0.295, 0.86, 0));
    }
    const torso = mesh(new THREE.CapsuleGeometry(0.17, 0.42, 8, 16), top, 0, 1.17, 0);
    torso.scale.z = 0.7;
    body.add(torso);
    body.add(mesh(new THREE.CylinderGeometry(0.05, 0.055, 0.1, 12), skin, 0, 1.5, 0));
    body.add(mesh(new THREE.SphereGeometry(0.11, 24, 16), skin, 0, 1.64, 0));
    const cap = mesh(new THREE.SphereGeometry(0.117, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), hair, 0, 1.65, -0.01);
    cap.rotation.x = -0.25;
    body.add(cap);
    return g;
}

// SunCafe: weißer Würfel mit gelber Sonne, Tasse obendrauf
function sunCafe() {
    const g = new THREE.Group();
    g.add(mesh(new THREE.BoxGeometry(0.7, 0.7, 0.7), mat(LIGHT, 0.6), 0, 0.35, 0));
    g.add(mesh(new THREE.CircleGeometry(0.16, 32), new THREE.MeshStandardMaterial({ color: YELLOW, emissive: YELLOW, emissiveIntensity: 0.25 }), 0, 0.42, 0.351));
    g.add(mesh(new THREE.CylinderGeometry(0.07, 0.055, 0.12, 24), mat(0xffffff, 0.3), 0.1, 0.76, 0.05));
    const handle = mesh(new THREE.TorusGeometry(0.035, 0.01, 8, 16), mat(0xffffff, 0.3), 0.18, 0.77, 0.05);
    g.add(handle);
    return g;
}

// Pult mit Monitor: Tischplatte auf zwei Wangen, Monitor auf Fuß
function desk() {
    const g = new THREE.Group();
    const frame = mat(DARK, 0.5, 0.3);
    g.add(mesh(new THREE.BoxGeometry(1.2, 0.04, 0.6), mat(LIGHT, 0.5), 0, 0.74, 0));
    for (const side of [-1, 1]) g.add(mesh(new THREE.BoxGeometry(0.04, 0.72, 0.55), frame, side * 0.56, 0.36, 0));
    g.add(mesh(new THREE.BoxGeometry(0.2, 0.015, 0.15), frame, 0, 0.77, -0.12));
    g.add(mesh(new THREE.BoxGeometry(0.04, 0.24, 0.03), frame, 0, 0.89, -0.15));
    g.add(mesh(new THREE.BoxGeometry(0.72, 0.42, 0.03), frame, 0, 1.15, -0.13));
    g.add(mesh(new THREE.PlaneGeometry(0.68, 0.38), new THREE.MeshBasicMaterial({ color: 0x3a4250 }), 0, 1.15, -0.114));
    g.add(mesh(new THREE.BoxGeometry(0.42, 0.015, 0.14), mat(GREY), 0, 0.77, 0.12));
    return g;
}
