import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

/* ---------- Cômodos (coordenadas do Blender: x, y no plano; o piso fica em z=0) ---------- */
const COMODOS = [
  { id: 'recepcao',   nome: 'Recepção',        x: [-15, -5.3],   y: [-9.9, -5.4], ac: true },
  { id: 'hall',       nome: 'Hall / Escada',   x: [-10.3, -4.9], y: [-5.4, 1.2],  ac: false },
  { id: 'atrio',      nome: 'Átrio',           x: [-4.9, 9.7],   y: [-8, -2.4],   ac: false },
  { id: 'openspace',  nome: 'Open Space',      x: [-4.9, 5.7],   y: [-2.4, 1.2],  ac: true },
  { id: 'corredor',   nome: 'Corredor',        x: [-9.4, 5.7],   y: [1.2, 2.4],   ac: false },
  { id: 'escritorio', nome: 'Escritório',      x: [-9.4, -2.66], y: [2.4, 7.3],   ac: true },
  { id: 'veritas',    nome: 'Reunião 1 · Veritas', x: [-2.66, 0.82], y: [2.4, 7.3], ac: true },
  { id: 'tikvah',     nome: 'Reunião 2 · Tikvah',  x: [0.82, 5.7],   y: [2.4, 7.3], ac: true },
  { id: 'copa',       nome: 'Copa / Lounge',   x: [-13, -9.4],   y: [1.2, 7.3],   ac: true },
];
// centro da luminária (cabeça) de cada poste no Blender: x, y, z da face de baixo
const POSTES = [[-4.228, -11.664, 4.208], [-10.172, -12.251, 4.208], [-14.984, -12.251, 4.208], [-0.731, -17.271, 4.089]];
// Blender (x, y, z) -> three (x, z, -y)
const b2t = (x, y, z = 0) => new THREE.Vector3(x, z, -y);

/* ---------- Estado (salvo no navegador) ---------- */
const PADRAO = () => ({
  noite: false, tetoAberto: false,
  comodos: Object.fromEntries(COMODOS.map(c => [c.id, { luz: false, brilho: 80, kelvin: 3500, ac: false, set: 23 }])),
  externa: false, portao: true, alarme: false, persianas: 100,
});
let E;
try { E = Object.assign(PADRAO(), JSON.parse(localStorage.getItem('xpto-casa') || '{}')); } catch { E = PADRAO(); }
for (const c of COMODOS) E.comodos[c.id] ??= PADRAO().comodos[c.id];
for (const id in E.comodos) if (!COMODOS.some(c => c.id === id)) delete E.comodos[id];
E.tetoAberto = false; // sempre começa com a vista fechada
E.noite = true;       // sempre começa de noite; o botão troca pra dia
const salvar = () => localStorage.setItem('xpto-casa', JSON.stringify(E));
const tempAtual = Object.fromEntries(COMODOS.map(c => [c.id, 25 + Math.random() * 2]));
const presenca = Object.fromEntries(COMODOS.map(c => [c.id, Math.random() < 0.4]));

/* ---------- Renderizador e cena ---------- */
const canvas = document.getElementById('cena');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
// fundo escuro também de dia (pedido do cliente)
const CEU_DIA = new THREE.Color('#070a12'), CEU_NOITE = new THREE.Color('#070a12');
scene.background = CEU_DIA.clone();
scene.fog = new THREE.Fog(scene.background, 120, 320);

const camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.3, 800);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI * 0.48;
controls.minDistance = 8; controls.maxDistance = 160;

const hemi = new THREE.HemisphereLight('#dfeaff', '#5b5246', 1.2);
scene.add(hemi);
const sol = new THREE.DirectionalLight('#fff3df', 2.6);
sol.position.set(40, 70, 30);
sol.castShadow = true;
sol.shadow.mapSize.set(2048, 2048);
Object.assign(sol.shadow.camera, { left: -55, right: 55, top: 55, bottom: -55, near: 1, far: 220 });
sol.shadow.bias = -0.0004;
scene.add(sol, sol.target);
sol.target.position.set(-12, 0, -6);

/* ---------- Vistas da câmera ---------- */
const ALVO = new THREE.Vector3(-12, 0, -6);
const VISTAS = {
  fechada: { pos: new THREE.Vector3(40, 30, 58), alvo: new THREE.Vector3(-6, 6, 0) },
  aberta:  { pos: new THREE.Vector3(-3, 38, 24), alvo: new THREE.Vector3(-3, 0, 1.5) },
};
camera.position.copy(VISTAS.fechada.pos); controls.target.copy(VISTAS.fechada.alvo);
let voo = null;
function voar(v, dur = 1.6) {
  voo = { t: 0, dur, p0: camera.position.clone(), a0: controls.target.clone(), p1: v.pos.clone(), a1: v.alvo.clone() };
}
const suave = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

/* ---------- Luzes dos cômodos ---------- */
const kelvinCor = k => {
  const t = (k - 2700) / (6500 - 2700);
  return new THREE.Color('#ffb15c').lerp(new THREE.Color('#e4eeff'), THREE.MathUtils.clamp(t, 0, 1));
};
const brilhoGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const RT = {}; // runtime por cômodo
for (const c of COMODOS) {
  const w = c.x[1] - c.x[0], d = c.y[1] - c.y[0];
  const centro = b2t((c.x[0] + c.x[1]) / 2, (c.y[0] + c.y[1]) / 2, 0);
  const area = w * d;
  // várias lâmpadas em cômodos compridos
  const n = Math.max(1, Math.round(Math.max(w, d) / 6));
  const luzes = [];
  for (let i = 0; i < n; i++) {
    const f = (i + .5) / n;
    const p = w >= d ? b2t(c.x[0] + w * f, (c.y[0] + c.y[1]) / 2, 2.7) : b2t((c.x[0] + c.x[1]) / 2, c.y[0] + d * f, 2.7);
    const L = new THREE.PointLight('#ffd9a0', 0, Math.max(w, d) / n * 1.6 + 4, 1.4);
    L.position.copy(p); scene.add(L); luzes.push(L);
  }
  const glowMat = new THREE.MeshBasicMaterial({ color: '#ffcf80', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  const glow = new THREE.Mesh(brilhoGeo, glowMat);
  glow.scale.set(w * .96, 1, d * .96); glow.position.copy(centro).setY(0.06); glow.renderOrder = 2;
  scene.add(glow);
  RT[c.id] = { luzes, glow, centro, area, nivel: 0, cor: new THREE.Color() };
}
const postes = POSTES.map(([x, y, z]) => {
  // spot saindo da luminária para baixo, com um pouco de abertura
  const L = new THREE.SpotLight('#ffc98a', 0, 22, Math.PI / 3.2, .55, 1.4);
  L.position.copy(b2t(x, y, z - 0.03)); L.target.position.copy(b2t(x, y, 0)); scene.add(L, L.target);
  return L;
});
const lentesPoste = []; // material da lente (Material.057) acende junto

/* ---------- Carregar o modelo ---------- */
const teto = [], vidros = [];
const draco = new DRACOLoader().setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
const loader = new GLTFLoader().setDRACOLoader(draco);
const barra = document.getElementById('progresso');
loader.load('modelo/casa.glb', gltf => {
  const raiz = gltf.scene;
  raiz.traverse(o => {
    if (!o.isMesh) return;
    o.castShadow = o.receiveShadow = true;
    let nome = o.name, p = o;
    while (p && !/^TETO_/.test(p.name)) p = p.parent;
    if (p) {
      o.material = Array.isArray(o.material) ? o.material.map(m => m.clone()) : o.material.clone();
      // só fica transparente durante a animação (opaco fechado evita peças sumirem por ordem de desenho)
      for (const m of [].concat(o.material)) { m.userData.op = m.opacity; m.userData.transp = m.transparent; }
      teto.push(o);
    }
    if (o.name === 'Vert056_2') { // vão de vidro da recepção (perto do balcão): insulfilm escuro, só nele
      const m = o.material = o.material.clone();
      m.color.set('#0b0e12'); m.metalness = .3; m.roughness = .12;
      m.transparent = true; m.depthWrite = false; m.opacity = .86;
      m.userData.transp = true; m.userData.op = m.opacity; // fora de "vidros": as persianas não mexem nele
      return;
    }
    for (const m of [].concat(o.material)) {
      if (/glass|vidro/i.test(m.name)) {
        m.transparent = true; m.depthWrite = false; m.opacity = Math.min(m.opacity, .45);
        m.userData.transp = true; m.userData.op = m.opacity; vidros.push(m);
      }
    }
  });
  scene.add(raiz);
  raiz.updateMatrixWorld(true);
  aplicarGrama(raiz);
  aplicarPortoes(raiz);
  criarPainel();
  fecharFundos(raiz);
  criarTela();
  criarTelao();
  criarCameraTorre(raiz);
  criarTvHall();
  montarPortas(raiz);
  criarArCondicionados();
  trocarMonitores(raiz);
  trocarCadeiras(raiz);
  colocarRack();
  portasBanheiro(raiz);
  // cópia duplicada da porta da Sala 2 (bloco de vidro com maçaneta) no mesmo vão: ficava parada quando a porta abria
  const dup = raiz.getObjectByName('Plane015'); if (dup) dup.visible = false;
  // TV da sala de trás (Vert.122) atravessava 5 mm a parede e aparecia por trás da TV da sala vizinha: recua 1,2 cm
  const tvTras = raiz.getObjectByName('Vert122'); if (tvTras) { tvTras.position.x -= 0.012; tvTras.updateMatrixWorld(true); }
  // outros móveis que passavam da parede (em metros, coordenadas do Blender: dx, dy)
  const RECUOS = {
    Vert025: [0.012, 0],    // rack embaixo da TV: fundo aparecia na sala vizinha
    Vert050: [0.015, 0],    // balcão de madeira do hall: lateral no mesmo plano da parede (Vert044) piscava através dela
    Vert026: [0, -0.045],   // móvel de madeira do corredor entrava na sala
    Vert039: [0, -0.02],    // TV da parede do fundo
    Vert036: [0, -0.027],   // TV da parede do fundo
    Vert078: [0, -0.16],    // viga cinza da frente do Open Space: na ponta oeste atravessava o telão do CFTV
  };
  for (const [nome, [dx, dy]] of Object.entries(RECUOS)) {
    const o = raiz.getObjectByName(nome); if (!o) { console.warn('objeto não encontrado:', nome); continue; }
    o.position.x += dx; o.position.z -= dy; o.updateMatrixWorld(true); // y do Blender = -z do three
  }
  // lentes das luminárias dos postes: emissivo controlado pela iluminação externa
  raiz.traverse(o => {
    if (!o.isMesh) return;
    o.material = [].concat(o.material).map(m => {
      if (m.name !== 'Material.057') return m;
      const n = m.clone(); n.emissive = new THREE.Color('#ffd9a0'); n.emissiveIntensity = 0; lentesPoste.push(n); return n;
    });
    if (o.material.length === 1) o.material = o.material[0];
  });
  const tris = (() => { let n = 0; raiz.traverse(o => { if (o.isMesh) n += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; }); return n; })();
  console.log('modelo carregado:', Math.round(tris).toLocaleString(), 'triângulos;', teto.length, 'peças de teto');
  document.getElementById('carregando').classList.add('sumir');
  aplicarTudo(true);
}, ev => {
  if (ev.total) barra.style.width = (ev.loaded / ev.total * 100).toFixed(0) + '%';
  else document.getElementById('msg-carga').textContent = `Carregando modelo 3D… ${(ev.loaded / 1e6).toFixed(1)} MB`;
}, err => {
  document.getElementById('msg-carga').textContent = 'Erro ao carregar o modelo: ' + err.message;
});

/* ---------- Grama nos canteiros (no Blender era grama procedural, que não vai para o GLB) ---------- */
function aplicarGrama(raiz) {
  const tex = new THREE.TextureLoader().load('img/grama.jpg');
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 1, color: '#d8e8c8' });
  const p = new THREE.Vector3(), TAM = 2.5; // a textura se repete a cada 2,5 m
  raiz.traverse(o => {
    if (!o.isMesh || !/grass|grama/i.test([].concat(o.material)[0]?.name || '')) return;
    const pos = o.geometry.attributes.position, uv = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld); // UV pelo mundo: mesma escala nos dois canteiros
      uv[i * 2] = p.x / TAM; uv[i * 2 + 1] = p.z / TAM;
    }
    o.geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    o.material = mat;
  });
}

/* ---------- Portões de enrolar da ala (Vert.081 / Vert.082, Material.030, 3,65 x 3,24 m) ---------- */
function aplicarPortoes(raiz) {
  const tex = new THREE.TextureLoader().load('img/portao.jpg');
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const p = new THREE.Vector3();
  raiz.traverse(o => {
    if (!o.isMesh || [].concat(o.material)[0]?.name !== 'Material.030') return;
    o.geometry.computeBoundingBox();
    const bb = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld);
    const pos = o.geometry.attributes.position, uv = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) { // a imagem inteira cobre o portão
      p.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
      uv[i * 2] = (p.x - bb.min.x) / (bb.max.x - bb.min.x || 1);
      uv[i * 2 + 1] = (p.y - bb.min.y) / (bb.max.y - bb.min.y || 1);
    }
    o.geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    const m = new THREE.MeshStandardMaterial({ map: tex, roughness: .6, metalness: .3, side: THREE.DoubleSide });
    m.userData.op = 1; m.userData.transp = false; // faz parte do grupo do teto (some ao abrir)
    o.material = m;
  });
}

/* ---------- Fundo do prédio: embaixo do bloco vermelho (fundos, y +28.93 no Blender) ficava aberto ---------- */
// fecha com a mesma parede cinza (CCL Plaster Wall 02 da Vert.016) de ponta a ponta; some junto com o teto, como o bloco
function fecharFundos(raiz) {
  const ref = raiz.getObjectByName('Vert016_1'); if (!ref) return;
  const X0 = -41.14, X1 = 9.75, ALT = 4.36, FUNDO = 28.93 + 0.006, UV_M = 3; // UV_M = repetições da textura por metro, igual às paredes do modelo
  const g = new THREE.PlaneGeometry(X1 - X0, ALT + 0.02);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (X1 - X0) * UV_M, uv.getY(i) * ALT * UV_M);
  const mat = ref.material.clone();
  mat.side = THREE.DoubleSide;
  mat.userData.op = mat.opacity; mat.userData.transp = mat.transparent;
  const m = new THREE.Mesh(g, mat);
  m.name = 'TETO_parede_fundos'; m.castShadow = m.receiveShadow = true;
  m.position.copy(b2t((X0 + X1) / 2, FUNDO, ALT / 2 - 0.01));
  m.rotation.y = Math.PI; // olha para fora (+y no Blender = -z no three)
  scene.add(m);
  teto.push(m);
}

/* ---------- Painel XPTO na parede branca da fachada (Vert.072: x 6.47–9.75, y -2.5, z 0–4.36) ---------- */
function criarPainel() {
  const tex = new THREE.TextureLoader().load('img/painel-xpto.jpg');
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const X0 = 6.47, X1 = 9.75, ALT = 4.36, CORTE = 3.1, FRENTE = -2.5 - 0.015;
  const parte = (z0, z1, nome) => {
    const g = new THREE.PlaneGeometry(X1 - X0, z1 - z0);
    const uv = g.attributes.uv; // mostra só a faixa da imagem que cabe nessa altura
    for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) ? z1 / ALT : z0 / ALT);
    const m = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: '#ffffff', emissiveIntensity: .35, roughness: .55 });
    const mesh = new THREE.Mesh(g, m);
    mesh.name = nome; mesh.receiveShadow = true;
    mesh.position.copy(b2t((X0 + X1) / 2, FRENTE, (z0 + z1) / 2));
    scene.add(mesh);
    return mesh;
  };
  parte(0, CORTE, 'painel_xpto');
  const topo = parte(CORTE, ALT, 'TETO_painel_xpto'); // some junto com o teto
  topo.material.userData.op = 1; topo.material.userData.transp = false;
  teto.push(topo);
}

/* ---------- Tela do corredor (Vert.030: área da tela x -2.98..-2.31, z 0.84..2.03, parede y≈2.38) ---------- */
const CARROSSEL_TV = ['img/tela-natal.jpg', 'img/tela-anonovo.jpg'], TEMPO_SLIDE = 8000, TEMPO_FADE = 1200;
function criarTela() {
  // carrossel: cada imagem fica TEMPO_SLIDE na tela e passa para a próxima com uma troca suave (fade)
  const cv = document.createElement('canvas'); cv.width = 768; cv.height = 1365;
  const cx = cv.getContext('2d');
  const tex = new THREE.CanvasTexture(cv);
  Promise.all(CARROSSEL_TV.map(src => new Promise(ok => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; })))
    .then(lista => {
      const imgs = lista.filter(Boolean); if (!imgs.length) return;
      let atual = 0;
      const pintar = (a, b, t) => { cx.globalAlpha = 1; cx.drawImage(a, 0, 0, 768, 1365); if (b) { cx.globalAlpha = t; cx.drawImage(b, 0, 0, 768, 1365); cx.globalAlpha = 1; } tex.needsUpdate = true; };
      pintar(imgs[0]);
      if (imgs.length < 2) return;
      setInterval(() => {
        const a = imgs[atual], b = imgs[(atual + 1) % imgs.length], t0 = performance.now();
        atual = (atual + 1) % imgs.length;
        const passo = () => { const t = Math.min(1, (performance.now() - t0) / TEMPO_FADE); pintar(a, b, t * t * (3 - 2 * t)); if (t < 1) requestAnimationFrame(passo); };
        requestAnimationFrame(passo);
      }, TEMPO_SLIDE);
    });
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const mat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: '#ffffff', emissiveIntensity: .45, roughness: .35 });
  const geo = new THREE.PlaneGeometry(0.673, 1.194), malhas = [];
  // o painel vai de y 2.341 a 2.409 no Blender: um lado olha para o open space (-y), o outro para o escritório (+y)
  for (const [y, virar] of [[2.341 - 0.004, false], [2.409 + 0.004, true]]) {
    const m = new THREE.Mesh(geo, mat);
    m.position.copy(b2t(-2.646, y, 1.435));
    if (virar) m.rotation.y = Math.PI; // -y no Blender = +z no three (frente padrão do plano)
    scene.add(m); malhas.push(m);
  }
  registrarTela('TV · Corredor', 'Natal e Ano-Novo', mat, malhas);
}

/* ---------- Telão do hall (Vert.012): mosaico de câmeras de segurança nos dois lados ---------- */
function criarTelao() {
  // mosaico desenhado num canvas: por cima da imagem, a cada meio segundo, relógio correndo e bolinha REC piscando em cada câmera
  const cv = document.createElement('canvas'); cv.width = 2048; cv.height = 776;
  const cx = cv.getContext('2d');
  const tex = new THREE.CanvasTexture(cv);
  cvTelao = cv; // a janela da CAM 06 copia o quadro dela daqui
  const img = new Image();
  img.onload = () => {
    cx.drawImage(img, 0, 0, 2048, 776);
    const COLS = [6, 687, 1368], LINHAS = [0, 385];
    const cams = [];
    for (const y0 of LINHAS) for (const x0 of COLS) {
      cams.push({ x0, y0, atraso: cams.length % 3 === 2 ? 1000 : 0 });
    }
    const dois = n => String(n).padStart(2, '0');
    const atualizar = () => {
      const agora = Date.now(), pisca = Math.floor(agora / 600) % 2 === 0;
      for (const c of cams) {
        const t = new Date(agora + c.atraso);
        // apaga o texto antigo copiando por cima um trecho limpo da mesma faixa (a faixa é translúcida, cor fixa ficaria marcada)
        cx.drawImage(img, c.x0 + 215, c.y0 + 356, 200, 26, c.x0 + 8, c.y0 + 356, 200, 26);
        cx.fillStyle = '#d6dccf'; cx.font = '15px "Courier New", Consolas, monospace'; cx.textBaseline = 'alphabetic';
        cx.fillText(`${dois(t.getDate())}/${dois(t.getMonth() + 1)}/${t.getFullYear()}  ${dois(t.getHours())}:${dois(t.getMinutes())}:${dois(t.getSeconds())}`, c.x0 + 11, c.y0 + 374);
        cx.drawImage(img, c.x0 + 540, c.y0 + 8, 28, 28, c.x0 + 584, c.y0 + 8, 28, 28);
        if (pisca) { cx.fillStyle = '#ff2a2a'; cx.beginPath(); cx.arc(c.x0 + 598, c.y0 + 22, 7, 0, Math.PI * 2); cx.fill(); }
      }
      tex.needsUpdate = true;
    };
    atualizar(); setInterval(atualizar, 300);
  };
  img.src = 'img/telao-cftv.jpg';
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const mat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: '#ffffff', emissiveIntensity: .55, roughness: .8, metalness: 0 });
  const geo = new THREE.PlaneGeometry(3.534, 1.297), malhas = [];
  // painel levemente inclinado, normais do modelo invertidas: a superfície do lado +x (open space) fica em x≈-4.807, a do -x (hall) em x≈-4.889
  for (const [x, nx, nz] of [[-4.807 + 0.008, 1, -0.07], [-4.889 - 0.008, -1, 0.07]]) {
    const m = new THREE.Mesh(geo, mat);
    m.position.copy(b2t(x, -0.651, 2.4735));
    m.lookAt(m.position.clone().add(b2t(nx, 0, nz)));
    scene.add(m); malhas.push(m);
  }
  registrarTela('Telão · Câmeras', 'Mosaico do CFTV', mat, malhas);
}

/* ---------- Torre de vigilância do estacionamento (CanoParte1_Mesh): câmera PTZ girando com LED; clique abre a CAM 06 ---------- */
let cvTelao = null, ptz = null, ledPtz = null;
const torreMalhas = [];
function criarCameraTorre(raiz) {
  const torre = raiz.getObjectByName('CanoParte1_Mesh');
  if (!torre) { console.warn('torre de vigilância não encontrada'); return; }
  torre.traverse(o => { if (o.isMesh) torreMalhas.push(o); });
  const branco = new THREE.MeshStandardMaterial({ color: '#e9ecef', roughness: .4, metalness: .1 });
  const escuro = new THREE.MeshStandardMaterial({ color: '#16191e', roughness: .25, metalness: .3 });
  const vidro = new THREE.MeshStandardMaterial({ color: '#05070a', roughness: .05, metalness: .6, emissive: '#0a1a2a', emissiveIntensity: .6 });
  const g = new THREE.Group();
  g.position.set(-23.0, 5.18, 22.62); // em cima da placa do topo do mastro
  scene.add(g);
  const add = (pai, geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; pai.add(m); torreMalhas.push(m); return m; };
  add(g, new THREE.CylinderGeometry(.03, .045, .08, 16), escuro, 0, .04, 0);        // base fixa
  ptz = new THREE.Group(); ptz.position.y = .08; g.add(ptz);                         // parte que gira (pan)
  add(ptz, new THREE.CylinderGeometry(.06, .06, .05, 24), branco, 0, .025, 0);        // pescoço
  const cab = new THREE.Group(); cab.position.y = .12; cab.rotation.x = -.22; ptz.add(cab); // cabeça inclinada para o chão (tilt)
  add(cab, new THREE.BoxGeometry(.11, .10, .26), branco, 0, 0, .02);                 // corpo da câmera
  add(cab, new THREE.BoxGeometry(.13, .012, .30), branco, 0, .057, .035);            // parassol
  add(cab, new THREE.CylinderGeometry(.038, .038, .012, 24).rotateX(Math.PI / 2), vidro, 0, 0, .155); // lente
  add(cab, new THREE.BoxGeometry(.004, .07, .07), escuro, .0555, 0, -.02);           // braço lateral
  add(cab, new THREE.BoxGeometry(.004, .07, .07), escuro, -.0555, 0, -.02);
  ledPtz = new THREE.Mesh(new THREE.SphereGeometry(.011, 12, 8), new THREE.MeshBasicMaterial({ color: '#ff2020' }));
  ledPtz.position.set(.04, .035, .152); cab.add(ledPtz);
}
function animarPtz() {
  if (!ptz) return;
  const t = performance.now() / 1000;
  ptz.rotation.y = -0.6 + Math.sin(t * 0.22) * 1.15; // varre o estacionamento devagar, ida e volta
  ledPtz.visible = Math.floor(t / 0.6) % 2 === 0;
}
// janela "ao vivo" da CAM 06: copia o quadro da câmera 6 do telão (com relógio e REC) enquanto está aberta
const modalCam = document.createElement('div');
modalCam.id = 'cam06';
modalCam.innerHTML = `<div class="caixa"><div class="cab"><span>📹 CAM 06 · Estacionamento <i class="vivo">● AO VIVO</i></span><button class="fechar" aria-label="Fechar">✕</button></div>
  <canvas width="675" height="385"></canvas><div class="sub">Torre de vigilância móvel · câmera PTZ com visão noturna</div></div>`;
document.body.appendChild(modalCam);
const cxCam = modalCam.querySelector('canvas').getContext('2d');
let timerCam = null;
function abrirCam06() {
  const desenhar = () => { if (cvTelao) cxCam.drawImage(cvTelao, 1368, 385, 675, 385, 0, 0, 675, 385); };
  desenhar(); clearInterval(timerCam); timerCam = setInterval(desenhar, 300);
  modalCam.classList.add('mostra');
}
function fecharCam06() { modalCam.classList.remove('mostra'); clearInterval(timerCam); }
modalCam.addEventListener('click', e => { if (e.target === modalCam || e.target.closest('.fechar')) fecharCam06(); });
addEventListener('keydown', e => { if (e.key === 'Escape') fecharCam06(); });

/* ---------- TV do hall (Vert.068): tela preta com o logo ---------- */
function criarTvHall() {
  const tex = new THREE.TextureLoader().load('img/tv-hall.jpg');
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const mat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: '#ffffff', emissiveIntensity: .5, roughness: .5 });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1.602, 0.901), mat);
  m.position.copy(b2t(-8.098, -2.572 - 0.004, 2.0495)); // a tela olha para -y no Blender = frente padrão do plano
  scene.add(m);
  registrarTela('TV · Hall', 'Logo XPTO', mat, [m]);
}

/* ---------- Liga/desliga das telas: desligada = tela preta brilhante; sempre começa ligada ---------- */
const telas = [];
function registrarTela(nome, conteudo, mat, malhas) {
  telas.push({ nome, conteudo, mat, malhas, ligada: true, brilho: mat.emissiveIntensity });
  desenharCardsTelas();
}
function alternarTela(t, quieto = false) {
  t.ligada = !t.ligada;
  t.mat.color.set(t.ligada ? '#ffffff' : '#050505');
  t.mat.emissiveIntensity = t.ligada ? t.brilho : 0;
  t.mat.roughness = t.ligada ? t.mat.userData.rug ?? t.mat.roughness : (t.mat.userData.rug ??= t.mat.roughness, 0.15);
  desenharCardsTelas();
  som(t.ligada ? 'tv_liga' : 'tv_desliga');
  if (!quieto) aviso(`${t.nome}: ${t.ligada ? 'ligada' : 'desligada'}`);
}
function desenharCardsTelas() {
  const box = document.getElementById('telas-cards'); if (!box) return;
  box.innerHTML = telas.map((t, i) => `<div class="comodo" id="tl-${i}"><div class="comodo-cab">
    <button class="lamp ${t.ligada ? 'on' : ''}" data-acao="tela">📺</button>
    <span class="nome">${t.nome}<span class="sub">${t.ligada ? 'Ligada · ' + t.conteudo : 'Desligada'}</span></span></div></div>`).join('');
}

/* ---------- Ar-condicionado split (modelo do cassino) com gotículas quando está ligado ---------- */
// pos = Blender (x, y, z) do centro do aparelho encostado na parede; rotY gira a frente (-z do modelo) para dentro da sala
const PONTOS_AR = [
  { comodo: 'tikvah', nome: 'Tikvah', pos: [0.818 + 0.004, 4.69, 2.45], rotY: -Math.PI / 2 }, // parede atrás das cadeiras da Sala 4
  { comodo: 'veritas', nome: 'Veritas', pos: [-2.662 + 0.004, 4.83, 2.45], rotY: -Math.PI / 2 }, // parede oeste da sala das 4 cadeiras
  { comodo: 'escritorio', nome: 'Sala da TV', pos: [-6.351 + 0.004, 4.324, 2.62], rotY: -Math.PI / 2 }, // em cima da TV (Vert.100)
  { comodo: 'copa', nome: 'Copa / Lounge', pos: [-12.93 + 0.006, 4.74, 2.62], rotY: -Math.PI / 2 }, // em cima da TV com moldura de madeira (Vert.023)
];
const ares = [];
const texGota = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.35, 'rgba(200,235,255,.8)'); gr.addColorStop(1, 'rgba(160,210,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
})();
function criarArCondicionados() {
  new GLTFLoader().load('modelo/ar_split.glb', g => {
    for (const p of PONTOS_AR) {
      const o = g.scene.clone(true);
      o.position.copy(b2t(...p.pos)); o.rotation.y = p.rotY;
      scene.add(o);
      const malhas = []; o.traverse(m => { if (m.isMesh) malhas.push(m); });
      const defl = o.getObjectByName('Defletor_movel');
      // gotículas: partículas no espaço do aparelho, saindo da boca de ar (embaixo, na frente) para frente e para baixo
      const N = 110, pos = new Float32Array(N * 3), cor = new Float32Array(N * 3), vida = new Float32Array(N), vel = [];
      for (let i = 0; i < N; i++) { vida[i] = Math.random() * 1.8; vel.push(new THREE.Vector3()); }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(cor, 3));
      const pts = new THREE.Points(geo, new THREE.PointsMaterial({
        map: texGota, size: .065, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      }));
      pts.frustumCulled = false;
      o.add(pts);
      ares.push({ o, malhas, defl, deflRot0: defl ? defl.rotation.x : 0, abre: 0, pts, vida, vel, comodo: p.comodo, nome: p.nome });
    }
  }, undefined, e => console.warn('ar-condicionado não carregou:', e));
}
function animarAres(dt) {
  for (const a of ares) {
    const ligado = !!E.comodos[a.comodo]?.ac;
    a.abre += ((ligado ? 1 : 0) - a.abre) * Math.min(1, dt * 3);
    if (a.defl) a.defl.rotation.x = a.deflRot0 - a.abre * .55; // aleta de baixo abre
    const P = a.pts.geometry.attributes.position, C = a.pts.geometry.attributes.color;
    for (let i = 0; i < a.vida.length; i++) {
      a.vida[i] += dt;
      if (a.vida[i] > 1.8) { // renasce na saída de ar (só sai gota nova com o ar ligado)
        a.vida[i] = ligado ? Math.random() * .2 : 99;
        P.setXYZ(i, (Math.random() - .5) * .76, -.11, -.24);
        a.vel[i].set((Math.random() - .5) * .05, -.12 - Math.random() * .18, -.35 - Math.random() * .3);
      }
      if (a.vida[i] > 1.8) { C.setXYZ(i, 0, 0, 0); continue; }
      const v = a.vel[i]; v.y -= .12 * dt; // cai devagar, como névoa fria
      P.setXYZ(i, P.getX(i) + v.x * dt, P.getY(i) + v.y * dt, P.getZ(i) + v.z * dt);
      const t = a.vida[i] / 1.8, k = Math.sin(Math.PI * t) * .9 * a.abre; // aparece e some suave
      C.setXYZ(i, .75 * k, .9 * k, 1 * k);
    }
    P.needsUpdate = true; C.needsUpdate = true;
  }
}

/* ---------- Cópias repetidas desenhadas de uma vez (InstancedMesh) ----------
   Para cada malha do modelo cria um InstancedMesh com uma instância por posição: 29 cadeiras = 1 desenho por peça,
   em vez de 29. "matrizes" = posição/rotação/escala de cada cópia no mundo. */
function instanciar(modelo, matrizes) {
  modelo.updateMatrixWorld(true);
  const tmp = new THREE.Matrix4();
  modelo.traverse(m => {
    if (!m.isMesh) return;
    const im = new THREE.InstancedMesh(m.geometry, m.material, matrizes.length);
    matrizes.forEach((M, i) => im.setMatrixAt(i, tmp.multiplyMatrices(M, m.matrixWorld)));
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere(); // para o descarte fora da câmera considerar todas as cópias
    im.name = 'inst_' + m.name;
    scene.add(im);
  });
}
// matriz a partir de posição (Blender), giro em y e escala
const matrizDe = (posB, rotY, esc = 1) => new THREE.Matrix4().compose(
  b2t(...posB), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY), new THREE.Vector3(esc, esc, esc));

/* ---------- Monitores duplos com braço articulado nas mesas do Open Space (substituem os monitores antigos) ---------- */
const MONITORES_ANTIGOS = ['Vert015', 'Vert009', 'Vert010', 'Vert011', 'Vert017', 'Vert018', // telas
  'Vert007', 'Vert004', 'Vert016', 'Circle', 'Circle001', 'Circle002', 'Circle003', 'Circle004', 'Circle005', 'Circle006', 'Circle007', 'Circle008']; // pés
// mesas (Blender): centro x do tampo de 1,20 m; cada lado com as posições y das cadeiras
const MESAS_OPEN = [
  { cx: -3.02, leste: [0.25, -0.88, -1.82], oeste: [0.43, -0.56, -1.83] },
  { cx: 0.65,  leste: [0.51, -0.55, -1.64], oeste: [0.43, -0.59, -1.83] },
  { cx: 3.63,  leste: [0.59, -0.55, -1.74], oeste: [0.43, -0.59, -1.83] },
];
const TAMPO_Z = 0.75, ESC_MON = 0.85, AFASTA_TELA = 0.30; // tela a 30 cm do meio da mesa; braço preso no meio
function trocarMonitores(raiz) {
  for (const n of MONITORES_ANTIGOS) { const o = raiz.getObjectByName(n); if (o) o.visible = false; }
  loader.load('modelo/monitores.glb', g => {
    const mats = [];
    for (const m of MESAS_OPEN) for (const [lado, sinal] of [['leste', 1], ['oeste', -1]]) for (const y of m[lado])
      mats.push(matrizDe([m.cx + sinal * AFASTA_TELA, y, TAMPO_Z], sinal * Math.PI / 2, ESC_MON)); // frente do modelo (+z) virada para a cadeira
    instanciar(g.scene, mats);
  }, undefined, e => console.warn('monitores não carregaram:', e));
  colocarPerifericos(raiz);
}

/* ---------- Cadeiras de escritório: troca as 29 "Office Chair" (111 mil triângulos cada) pela versão leve (~10 mil) ----------
   cadeira.glb está no mesmo referencial da Office Chair.001 exportada do Blender (raiz em x=y=0, com a rotação dela aplicada),
   então cada nova = matriz da raiz da cadeira antiga × inversa da raiz da .001 sem a translação horizontal. */
function trocarCadeiras(raiz) {
  const r1 = raiz.getObjectByName('Office_Chair');
  if (!r1) { console.warn('cadeira de referência não encontrada'); return; }
  raiz.updateMatrixWorld(true);
  const ref = r1.matrixWorld.clone(); ref.elements[12] = 0; ref.elements[14] = 0;
  const inv = ref.invert();
  // as malhas antigas já saíram do casa.glb na exportação; sobraram os nós-raiz (empties) com posição e rotação de cada cadeira
  const raizes = [];
  raiz.traverse(o => { if (!o.isMesh && /^Office_Chair\d*$/.test(o.name)) raizes.push(o); });
  loader.load('modelo/cadeira.glb', g => {
    const caixaModelo = new THREE.Box3().setFromObject(g.scene);
    const mats = raizes.map(r => {
      const M = new THREE.Matrix4().multiplyMatrices(r.matrixWorld, inv);
      // o modelo tem os rodízios 12 cm acima do chão: desce até encostar no piso (carpete a 5 mm)
      const caixa = caixaModelo.clone().applyMatrix4(M);
      return M.premultiply(new THREE.Matrix4().makeTranslation(0, 0.005 - caixa.min.y, 0));
    });
    // cadeiras extras (sem cadeira no modelo): mesa de madeira da sala do rack (x -8.46..-7.25, z -7.12..-4.72), duas de cada lado
    // giro igual ao das cadeiras do Open Space: ~167° olha para +x (lado oeste da mesa), ~-13° olha para -x (lado leste)
    for (const [x, z, graus] of [[-8.82, -6.5, 172], [-8.82, -5.32, 176], [-6.9, -6.5, -6], [-6.9, -5.32, -9]]) {
      const M = new THREE.Matrix4().makeRotationY(graus * Math.PI / 180).setPosition(x, 0, z);
      const caixa = caixaModelo.clone().applyMatrix4(M);
      mats.push(M.premultiply(new THREE.Matrix4().makeTranslation(0, 0.005 - caixa.min.y, 0)));
    }
    instanciar(g.scene, mats);
  }, undefined, e => console.warn('cadeira nova não carregou:', e));
}

/* ---------- Teclado ABNT2, mouse e mouse pad (imagem XPTO) em cada lugar das mesas do Open Space ---------- */
const PERIFERICOS_ANTIGOS = ['Plane009', 'Plane010', 'Plane011', // mouse pads
  'keys', 'feet', 'body', 'leds', 'keys001', 'feet001', 'body003', 'leds001', // teclados
  'wheel', 'buttons', 'body001', 'base', 'wheel001', 'buttons001', 'body002', 'base001', 'body004', // mouses
  'Laptop', 'screen', 'keyboard', 'sockets']; // notebook que ocupava o lugar do teclado
function colocarPerifericos(raiz) {
  for (const n of PERIFERICOS_ANTIGOS) { const o = raiz.getObjectByName(n); if (o) o.visible = false; }
  const texPad = new THREE.TextureLoader().load('img/painel-xpto.jpg');
  texPad.colorSpace = THREE.SRGBColorSpace; texPad.anisotropy = 8;
  const geoPad = new THREE.PlaneGeometry(0.21, 0.28).rotateX(-Math.PI / 2); // imagem em pé, topo virado para o monitor
  const matPad = new THREE.MeshStandardMaterial({ map: texPad, roughness: .85 });
  const carregar = url => new Promise((ok, erro) => loader.load(url, ok, undefined, erro));
  Promise.all([carregar('modelo/teclado.glb'), carregar('modelo/mouse.glb')]).then(([teclado, mouse]) => {
    // posto de trabalho: +z local = em direção à pessoa sentada, +x = à direita dela
    const postos = [];
    for (const m of MESAS_OPEN) for (const [lado, sinal] of [['leste', 1], ['oeste', -1]]) for (const y of m[lado])
      postos.push(matrizDe([m.cx + sinal * 0.45, y, TAMPO_Z], sinal * Math.PI / 2));
    const desloca = (x, y, z) => postos.map(P => P.clone().multiply(new THREE.Matrix4().makeTranslation(x, y, z)));
    instanciar(teclado.scene, postos);
    instanciar(new THREE.Mesh(geoPad, matPad), desloca(0.36, 0.002, 0));
    instanciar(mouse.scene, desloca(0.36, 0.003, 0.03));
  }).catch(e => console.warn('periféricos não carregaram:', e));
}

/* ---------- Portas de vidro do corredor: giram na dobradiça (lado oposto à maçaneta) para dentro das salas ---------- */
const portas = [];
const PECAS_PORTA = { Plane006: ['Vert045', 'Cylinder', 'Cylinder001'] };
function montarPortas(raiz) {
  for (const nome of ['Plane005', 'Plane016', 'Plane017', 'Plane006']) {
    const no = raiz.getObjectByName(nome);
    if (!no) { console.warn('porta não encontrada:', nome); continue; }
    const caixa = new THREE.Box3().setFromObject(no);
    // maçaneta fica no lado +x: dobradiça no lado -x, no meio da espessura do vidro
    const pivo = new THREE.Group();
    pivo.position.set(caixa.min.x + 0.01, 0, (caixa.min.z + caixa.max.z) / 2);
    scene.add(pivo); pivo.updateMatrixWorld(true);
    pivo.attach(no);
    // peças soltas no modelo que pertencem à porta (maçaneta da Sala 4 é separada do vidro)
    for (const extra of (PECAS_PORTA[nome] || [])) { const p = raiz.getObjectByName(extra); if (p) pivo.attach(p); else console.warn('peça da porta não encontrada:', extra); }
    const malhas = []; pivo.traverse(o => { if (o.isMesh) malhas.push(o); });
    // área de clique maior (invisível) que gira junto com a porta: de cima o vidro é só um risco fino
    const larg = caixa.max.x - caixa.min.x, alt = caixa.max.y - caixa.min.y;
    const alvo = new THREE.Mesh(new THREE.BoxGeometry(larg, alt, 0.35), new THREE.MeshBasicMaterial({ visible: false }));
    alvo.position.set(larg / 2, caixa.min.y + alt / 2, 0);
    pivo.add(alvo); malhas.push(alvo);
    portas.push({ pivo, malhas, aberta: false, ang: 0 });
  }
}

/* ---------- Portas dos banheiros (parede x≈-6.62): arte XPTO no lado de fora (+x); o banheiro fica do lado -x ---------- */
function portasBanheiro(raiz) {
  const PAREDE_X = -6.63; // face da parede do lado de fora; as portas saíam ~3 cm dela e mostravam a grossura
  for (const [nome, img] of [['Vert046', 'porta-banheiro-fem.jpg'], ['Vert033', 'porta-banheiro-masc.jpg']]) {
    const porta = raiz.getObjectByName(nome); if (!porta) { console.warn('porta do banheiro não encontrada:', nome); continue; }
    let c = new THREE.Box3().setFromObject(porta);
    porta.position.x += PAREDE_X + 0.001 - c.max.x; porta.updateMatrixWorld(true); // face da porta rente à parede
    c = new THREE.Box3().setFromObject(porta);
    const tex = new THREE.TextureLoader().load('img/' + img);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const m = new THREE.Mesh(new THREE.PlaneGeometry(c.max.z - c.min.z, c.max.y - c.min.y),
      new THREE.MeshStandardMaterial({ map: tex, roughness: .45 }));
    m.position.set(c.max.x + 0.002, (c.min.y + c.max.y) / 2, (c.min.z + c.max.z) / 2);
    m.rotation.y = Math.PI / 2; // olha para +x (lado de fora, hall); a direita da imagem fica em -z
    m.receiveShadow = true; m.name = 'arte_' + nome;
    scene.add(m); porta.attach(m); // acompanha a porta se um dia ela abrir
    // maçaneta de alavanca dos dois lados, a 1 m do chão, na borda direita de quem olha de fora (-z)
    const zBorda = c.min.z, sentido = 1; // alavanca aponta para o meio da porta
    const zM = zBorda + sentido * 0.07;
    for (const lado of [1, -1]) {
      const face = lado > 0 ? c.max.x : c.min.x;
      const g = criarMacaneta(sentido);
      g.position.set(face, 1.0, zM);
      if (lado < 0) g.scale.x = -1; // espelha para o lado de dentro
      scene.add(g); porta.attach(g);
    }
  }
}
const matMacaneta = new THREE.MeshStandardMaterial({ color: '#c9ccd0', metalness: .9, roughness: .28 });
function criarMacaneta(sentido) { // eixo x = para fora da porta; alavanca deitada ao longo de z
  const g = new THREE.Group();
  const roseta = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.012, 24), matMacaneta);
  roseta.rotation.z = Math.PI / 2; roseta.position.x = 0.006;
  const pescoco = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.05, 12), matMacaneta);
  pescoco.rotation.z = Math.PI / 2; pescoco.position.x = 0.035;
  const alavanca = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.016, 0.13), matMacaneta);
  alavanca.position.set(0.058, 0, sentido * 0.055);
  for (const p of [roseta, pescoco, alavanca]) { p.castShadow = true; g.add(p); }
  return g;
}

/* ---------- Rack de rede: sala da mesa de madeira (x -9.28..-6.42), canto ao lado da porta, de frente para a porta ---------- */
function colocarRack() {
  loader.load('modelo/rack.glb', g => {
    const r = g.scene;
    r.rotation.y = Math.PI / 2; // frente do modelo (+z) virada para +x: fundo na parede oeste, frente para o lado da porta
    r.updateMatrixWorld(true);
    const c = new THREE.Box3().setFromObject(r);
    // encosta na parede do corredor (z -2.5) e na parede oeste (x -9.28), 2 cm de folga
    r.position.set(-9.28 + 0.02 - c.min.x, -c.min.y + 0.002, -2.5 - 0.02 - c.max.z);
    r.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
    r.name = 'rack_rede';
    scene.add(r);
  }, undefined, e => console.warn('rack não carregou', e));
}

/* ---------- Teto: abrir / fechar ---------- */
let tetoT = 0; // 0 fechado, 1 aberto
function aplicarTeto(t) {
  const e = suave(t);
  for (const o of teto) {
    o.visible = e < .995;
    for (const m of [].concat(o.material)) {
      const transp = m.userData.transp || e > 0.001;
      if (m.transparent !== transp) { m.transparent = transp; m.needsUpdate = true; }
      m.opacity = m.userData.op * (1 - e);
    }
  }
  for (const g of new Set(teto.map(o => topoTeto(o)))) g.position.y = (g.userData.y0 ??= g.position.y) + e * 22;
}
function topoTeto(o) { let p = o; while (p.parent && !/^TETO_/.test(p.name)) p = p.parent; return p; }

/* ---------- Interface ---------- */
const $ = s => document.querySelector(s);
const abaComodos = $('#aba-comodos'), abaCenas = $('#aba-cenas'), abaSeg = $('#aba-seguranca');
let selecionado = null;

function htmlComodo(c) {
  const s = E.comodos[c.id];
  return `<div class="comodo" id="cm-${c.id}">
    <div class="comodo-cab">
      <button class="lamp ${s.luz ? 'on' : ''}" data-acao="luz" title="Acender/apagar">💡</button>
      <span class="nome">${c.nome}<span class="sub"></span></span>
      <span style="color:var(--suave)">▾</span>
    </div>
    <div class="comodo-corpo">
      <div class="linha"><label>Brilho</label><input type="range" min="5" max="100" value="${s.brilho}" data-acao="brilho"><span class="val v-brilho">${s.brilho}%</span></div>
      <div class="linha temp-k"><label>Tom da luz</label><input type="range" min="2700" max="6500" step="100" value="${s.kelvin}" data-acao="kelvin"><span class="val v-kelvin">${s.kelvin}K</span></div>
      ${c.ac ? `<div class="linha"><label>Ar-condicionado</label>
        <div class="ac"><button class="mm" data-acao="menos">−</button><span class="set">${s.set}°C</span><button class="mm" data-acao="mais">+</button></div>
        <button class="chave frio ${s.ac ? 'on' : ''}" data-acao="ac"></button></div>` : ''}
      <div class="linha"><label>Sensor</label><span class="pres-txt"></span></div>
    </div></div>`;
}
const NOMES_PORTA = ['Sala 3', 'Sala 2', 'Sala 1', 'Sala 4']; // mesma ordem de montarPortas: Plane005, Plane016, Plane017, Plane006
abaComodos.innerHTML = COMODOS.map(htmlComodo).join('') + [2, 1, 0, 3].map(i => `<div class="comodo" id="pt-${i}"><div class="comodo-cab">
    <button class="lamp" data-acao="porta" data-i="${i}">🚪</button>
    <span class="nome">Porta · ${NOMES_PORTA[i]}<span class="sub">Fechada</span></span></div></div>`).join('') + `
  <div id="telas-cards"></div>
  <div class="comodo" id="cm-externa"><div class="comodo-cab">
    <button class="lamp ${E.externa ? 'on' : ''}" data-acao="externa">🏮</button>
    <span class="nome">Iluminação externa<span class="sub">4 postes</span></span></div></div>`;

abaComodos.addEventListener('click', ev => {
  const el = ev.target.closest('[data-acao]'), box = ev.target.closest('.comodo');
  if (!box) return;
  if (box.id.startsWith('tl-')) { alternarTela(telas[+box.id.slice(3)]); return; }
  if (box.id.startsWith('pt-')) { const pt = portas[+box.id.slice(3)]; if (pt) alternarPorta(pt); else aviso('Aguarde o modelo carregar'); return; }
  const id = box.id.slice(3);
  if (!el) { if (id !== 'externa') selecionar(id, true); return; }
  const s = E.comodos[id];
  switch (el.dataset.acao) {
    case 'luz': s.luz = !s.luz; break;
    case 'ac': s.ac = !s.ac; aviso(`Ar-condicionado ${s.ac ? 'ligado' : 'desligado'} · ${nomeDe(id)}`); break;
    case 'mais': s.set = Math.min(30, s.set + 1); break;
    case 'menos': s.set = Math.max(16, s.set - 1); break;
    case 'externa': E.externa = !E.externa; break;
    default: return;
  }
  aplicarTudo();
});
abaComodos.addEventListener('input', ev => {
  const el = ev.target, box = el.closest('.comodo'); if (!box) return;
  const s = E.comodos[box.id.slice(3)];
  if (el.dataset.acao === 'brilho') { s.brilho = +el.value; s.luz = true; }
  if (el.dataset.acao === 'kelvin') { s.kelvin = +el.value; s.luz = true; }
  aplicarTudo();
});

const CENAS = [
  { ic: '☀️', nome: 'Expediente', desc: 'Todas as luzes em tom neutro, ar a 23°C', f: () => COMODOS.forEach(c => Object.assign(E.comodos[c.id], { luz: true, brilho: 90, kelvin: 4500, ac: c.ac, set: 23 })) },
  { ic: '👥', nome: 'Reunião', desc: 'Veritas e Tikvah com luz neutra e ar a 23°C, resto apagado', f: () => COMODOS.forEach(c => { const r = c.id === 'veritas' || c.id === 'tikvah'; Object.assign(E.comodos[c.id], { luz: r || c.id === 'corredor', brilho: r ? 70 : 40, kelvin: 4000, ac: r }); if (r) E.comodos[c.id].set = 23; }) },
  { ic: '🎬', nome: 'Cinema', desc: 'Luz quente a 20%, TVs ligadas e ar a 22°C', f: () => { COMODOS.forEach(c => Object.assign(E.comodos[c.id], { luz: true, brilho: 20, kelvin: 2700, ac: c.ac, set: 22 })); for (const t of telas) if (!t.ligada) alternarTela(t, true); } },
  { ic: '🌙', nome: 'Noite', desc: 'Só recepção e área externa, luz quente', f: () => { COMODOS.forEach(c => Object.assign(E.comodos[c.id], { luz: c.id === 'recepcao', brilho: 40, kelvin: 2700, ac: false })); E.externa = true; } },
  { ic: '⏻', nome: 'Apagar tudo', desc: 'Desliga luzes e ar-condicionado', f: () => { COMODOS.forEach(c => Object.assign(E.comodos[c.id], { luz: false, ac: false })); E.externa = false; } },
  { ic: '🔒', nome: 'Saindo', desc: 'Apaga tudo, tranca o portão e arma o alarme', f: () => { COMODOS.forEach(c => Object.assign(E.comodos[c.id], { luz: false, ac: false })); E.portao = true; E.alarme = true; E.externa = true; } },
];
abaCenas.innerHTML = CENAS.map((c, i) => `<button class="cena-bt" data-i="${i}"><span class="ic">${c.ic}</span><span><b>${c.nome}</b><small>${c.desc}</small></span></button>`).join('');
abaCenas.addEventListener('click', ev => {
  const b = ev.target.closest('.cena-bt'); if (!b) return;
  const c = CENAS[b.dataset.i]; c.f(); aplicarTudo(); aviso(`Cena “${c.nome}” ativada`);
});

function desenharSeguranca() {
  abaSeg.innerHTML = `
    <div class="disp"><span class="ic">${E.portao ? '🔒' : '🔓'}</span><span class="info"><b>Porta principal</b><small class="${E.portao ? 'estado-ok' : 'estado-alerta'}">${E.portao ? 'Trancada' : 'Destrancada'}</small></span><button class="chave ${E.portao ? 'on' : ''}" data-s="portao"></button></div>
    <div class="disp"><span class="ic">🚨</span><span class="info"><b>Alarme</b><small class="${E.alarme ? 'estado-ok' : ''}">${E.alarme ? 'Armado' : 'Desarmado'}</small></span><button class="chave ${E.alarme ? 'on' : ''}" data-s="alarme"></button></div>
    <div class="disp"><span class="ic">🪟</span><span class="info"><b>Persianas</b><small>${E.persianas}% abertas</small></span></div>
    <div class="linha" style="margin:-4px 4px 14px"><input type="range" min="0" max="100" value="${E.persianas}" data-s="persianas"></div>
    <div class="disp"><span class="ic">🔋</span><span class="info"><b>Gerador solar</b><small id="solar-txt"></small></span></div>
    <div class="disp"><span class="ic">📷</span><span class="info"><b>Câmeras</b><small class="estado-ok">4 online · gravando</small></span></div>`;
}
abaSeg.addEventListener('click', ev => {
  const b = ev.target.closest('.chave[data-s]'); if (!b) return;
  const k = b.dataset.s; E[k] = !E[k];
  if (k === 'alarme') aviso(E.alarme ? 'Alarme armado' : 'Alarme desarmado');
  if (k === 'portao') aviso(E.portao ? 'Porta trancada' : 'Porta destrancada');
  aplicarTudo();
});
abaSeg.addEventListener('input', ev => {
  if (ev.target.dataset.s === 'persianas') { E.persianas = +ev.target.value; ev.target.closest('.linha').previousElementSibling.querySelector('small').textContent = `${E.persianas}% abertas`; salvar(); aplicarVidros(); }
});

document.querySelectorAll('.aba').forEach(b => b.onclick = () => {
  document.querySelectorAll('.aba').forEach(x => x.classList.toggle('ativa', x === b));
  document.querySelectorAll('.conteudo-aba').forEach(x => x.classList.toggle('oculto', x.id !== 'aba-' + b.dataset.aba));
});

$('#bt-teto').onclick = () => {
  E.tetoAberto = !E.tetoAberto;
  voar(E.tetoAberto ? VISTAS.aberta : VISTAS.fechada, 1.8);
  aplicarTudo();
};
$('#bt-dia').onclick = () => { E.noite = !E.noite; aplicarTudo(); };
$('#bt-centro').onclick = () => voar(E.tetoAberto ? VISTAS.aberta : VISTAS.fechada, 1.2);

const nomeDe = id => COMODOS.find(c => c.id === id)?.nome ?? id;
let toastT;
function aviso(txt) {
  const t = $('#toast'); t.textContent = txt; t.classList.add('mostra');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('mostra'), 1800);
}
function selecionar(id, alternar = false) {
  const box = document.getElementById('cm-' + id);
  const aberto = box.classList.contains('aberto');
  document.querySelectorAll('.comodo').forEach(b => b.classList.remove('sel', 'aberto'));
  selecionado = (alternar && aberto) ? null : id;
  if (selecionado) { box.classList.add('sel', 'aberto'); box.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
  document.querySelectorAll('.rot').forEach(r => r.classList.toggle('sel', r.dataset.id === selecionado));
}

/* ---------- Rótulos 3D ---------- */
const rotulos = $('#rotulos');
for (const c of COMODOS) {
  const r = document.createElement('div');
  r.className = 'rot escondido'; r.dataset.id = c.id;
  r.innerHTML = `<span class="b">💡</span>${c.nome}<span class="extra"></span>`;
  r.onclick = () => { E.comodos[c.id].luz = !E.comodos[c.id].luz; selecionar(c.id); aplicarTudo(); };
  rotulos.appendChild(r);
  RT[c.id].rot = r;
}

/* ---------- Clique no 3D ---------- */
const ray = new THREE.Raycaster(), ptr = new THREE.Vector2();
const PISO = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.05);
let baixo = null;
canvas.addEventListener('pointerdown', e => baixo = [e.clientX, e.clientY]);
function alternarPorta(pt) {
  pt.aberta = !pt.aberta;
  som(pt.aberta ? 'porta_abre' : 'porta_fecha');
  const i = portas.indexOf(pt), card = document.getElementById('pt-' + i);
  if (card) { card.querySelector('.lamp').classList.toggle('on', pt.aberta); card.querySelector('.sub').textContent = pt.aberta ? 'Aberta' : 'Fechada'; }
  aviso(`Porta · ${NOMES_PORTA[i]}: ${pt.aberta ? 'aberta' : 'fechada'}`);
}
// mãozinha do mouse em cima de uma porta
canvas.addEventListener('pointermove', e => {
  if (e.buttons || !portas.length) return;
  ptr.set(e.clientX / innerWidth * 2 - 1, -e.clientY / innerHeight * 2 + 1);
  ray.setFromCamera(ptr, camera);
  canvas.style.cursor = ray.intersectObjects(portas.flatMap(p => p.malhas).concat(ares.flatMap(a => a.malhas), telas.flatMap(t => t.malhas), torreMalhas), false).length ? 'pointer' : '';
});
canvas.addEventListener('pointerup', e => {
  if (!baixo || Math.hypot(e.clientX - baixo[0], e.clientY - baixo[1]) > 5) return;
  ptr.set(e.clientX / innerWidth * 2 - 1, -e.clientY / innerHeight * 2 + 1);
  ray.setFromCamera(ptr, camera);
  // clicou na torre de vigilância? abre a CAM 06 ao vivo
  if (torreMalhas.length && ray.intersectObjects(torreMalhas, false).length) { abrirCam06(); return; }
  // clicou numa TV/telão? liga/desliga
  const hitTela = ray.intersectObjects(telas.flatMap(t => t.malhas), false)[0];
  if (hitTela) { alternarTela(telas.find(t => t.malhas.includes(hitTela.object))); return; }
  // clicou num ar-condicionado? liga/desliga o ar do cômodo
  const hitAr = ray.intersectObjects(ares.flatMap(a => a.malhas), false)[0];
  if (hitAr) {
    const a = ares.find(x => x.malhas.includes(hitAr.object)), s = E.comodos[a.comodo];
    s.ac = !s.ac;
    aviso(`Ar-condicionado ${s.ac ? 'ligado' : 'desligado'} · ${a.nome} (${s.set}°C)`);
    aplicarTudo();
    return;
  }
  // clicou numa porta? abre/fecha
  const hit = ray.intersectObjects(portas.flatMap(p => p.malhas), false)[0];
  if (hit) {
    alternarPorta(portas.find(p => p.malhas.includes(hit.object)));
    return;
  }
  // ponto no piso (y = 0) -> qual cômodo contém esse ponto
  const p = ray.ray.intersectPlane(PISO, new THREE.Vector3());
  if (!p) return;
  const bx = p.x, by = -p.z;
  const c = COMODOS.find(c => bx >= c.x[0] && bx <= c.x[1] && by >= c.y[0] && by <= c.y[1]);
  if (!c) return;
  if (!E.tetoAberto) { aviso('Abra o teto para controlar os cômodos'); return; }
  const id = c.id;
  E.comodos[id].luz = !E.comodos[id].luz;
  selecionar(id);
  aviso(`${nomeDe(id)}: luz ${E.comodos[id].luz ? 'acesa' : 'apagada'}`);
  aplicarTudo();
});

/* ---------- Efeitos sonoros (gerados no ElevenLabs, pasta audio/sfx) ---------- */
const SFX = Object.fromEntries(['interruptor', 'luz_liga', 'luz_desliga', 'ar_liga', 'ar_desliga', 'tv_liga', 'tv_desliga', 'porta_abre', 'porta_fecha', 'alarme']
  .map(n => { const a = new Audio(`audio/sfx/${n}.mp3`); a.preload = 'auto'; a.volume = .55; return [n, a]; }));
function som(n) {
  const a = SFX[n]; if (!a || performance.now() - (a.ultimo || -1e4) < 250) return; a.ultimo = performance.now(); // várias TVs de uma vez = um som só
  const c = a.cloneNode(); c.volume = a.volume; c.play().catch(() => {}); }
let antes = null; // estado da última vez, para tocar o efeito só no que mudou (vale para painel, clique no 3D, cenas e voz)
function sonsDaMudanca() {
  const agora = { luz: [...COMODOS.map(c => E.comodos[c.id].luz), E.externa], ac: COMODOS.map(c => E.comodos[c.id].ac), alarme: E.alarme };
  if (antes) {
    const acendeu = agora.luz.some((v, i) => v && !antes.luz[i]), apagou = agora.luz.some((v, i) => !v && antes.luz[i]);
    if (acendeu || apagou) som('interruptor');
    if (acendeu) som('luz_liga'); else if (apagou) som('luz_desliga'); // eletricidade ao acender, energia descendo ao apagar
    if (agora.ac.some((v, i) => v && !antes.ac[i])) som('ar_liga'); else if (agora.ac.some((v, i) => !v && antes.ac[i])) som('ar_desliga');
    if (agora.alarme && !antes.alarme) som('alarme');
  }
  antes = agora;
}

/* ---------- Comando de voz ("Jarvis") ----------
   O navegador reconhece a fala (Chrome/Edge, pt-BR, sem servidor). A resposta toca um MP3 gerado no ElevenLabs
   (voz Rafaella, pasta audio/voz); frase sem MP3 ainda é falada pela voz do próprio navegador. */
const FALAS = { // chave: [texto, tem MP3?]
  ola: ['Oi! Pode falar.', 1], nao_entendi: ['Desculpe, não entendi. Pode repetir?', 1],
  luz_on: ['Pronto, luz acesa.', 1], luz_off: ['Pronto, luz apagada.', 1],
  luzes_on: ['Todas as luzes acesas.', 1], luzes_off: ['Todas as luzes apagadas.', 1],
  ar_on: ['Ar-condicionado ligado.', 1], ar_off: ['Ar-condicionado desligado.', 1], temp: ['Temperatura ajustada.', 1],
  tv_on: ['Tevê ligada.', 1], tv_off: ['Tevê desligada.', 1],
  porta_on: ['Porta aberta.', 1], porta_off: ['Porta fechada.', 1],
  teto_on: ['Abrindo o teto.', 1], teto_off: ['Fechando o teto.', 1],
  dia: ['Agora é dia.', 1], noite: ['Agora é noite.', 1],
  cena_expediente: ['Modo expediente ativado. Bom trabalho!', 1], cena_reuniao: ['Modo reunião ativado.', 1],
  cena_cinema: ['Modo cinema ativado. Bom filme!', 1], cena_noite: ['Modo noite ativado.', 1],
  tudo_off: ['Desliguei tudo.', 1], saindo: ['Até logo! Alarme armado e porta trancada.', 1],
  alarme_on: ['Alarme armado.', 1], alarme_off: ['Alarme desarmado.', 1],
  persiana_on: ['Persianas abertas.', 1], persiana_off: ['Persianas fechadas.', 1],
  externa_on: ['Luz externa acesa.', 1], externa_off: ['Luz externa apagada.', 1],
};
// como cada cômodo pode ser chamado (sem acento, minúsculo)
const APELIDOS = {
  recepcao: ['recepcao', 'rececao', 'recessao', 'resepcao', 'recepicao', 'recepiscao'], hall: ['hall', 'escada'], atrio: ['atrio'], openspace: ['open space', 'openspace', 'espaco aberto', 'open'],
  corredor: ['corredor'], escritorio: ['escritorio', 'sala da tv'], copa: ['copa', 'lounge', 'cozinha'],
  veritas: ['veritas', 'veritaz', 'verita', 'reuniao 1', 'reuniao um', 'sala 1 de reuniao'],
  tikvah: ['tikvah', 'tikva', 'tik va', 'tic va', 'tiqva', 'tiqueva', 'chicava', 'tiqua', 'ticva', 'tikiva', 'tiquiva', 'tica va', 'tique va', 'reuniao 2', 'reuniao dois', 'sala 2 de reuniao'],
};
// distância entre palavras, para aceitar o nome escrito um pouco diferente pelo reconhecimento de voz ("tikvá", "veritá"...)
function distancia(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
const NOMES_PROPRIOS = { veritas: ['veritas'], tikvah: ['tikvah', 'tikva'] };
function salasDaFrase(t) {
  const ids = Object.keys(APELIDOS).filter(id => APELIDOS[id].some(a => t.includes(' ' + a + ' ') || t.includes(' ' + a)));
  const pal = t.trim().split(' ');
  const cands = pal.concat(pal.slice(1).map((w, i) => pal[i] + w)); // palavras soltas e duas juntas ("tic" + "va")
  for (const [id, nomes] of Object.entries(NOMES_PROPRIOS))
    if (!ids.includes(id) && cands.some(c => c.length >= 4 && nomes.some(n => distancia(c, n) <= Math.floor(n.length * .3)))) ids.push(id);
  // "sala de reunião" sem dizer qual: vale para as duas
  if (!ids.includes('veritas') && !ids.includes('tikvah') && /\breunia/.test(t)) ids.push('veritas', 'tikvah');
  return ids;
}
const semAcento = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const NUMS = { dezesseis: 16, dezessete: 17, dezoito: 18, dezenove: 19, vinte: 20, trinta: 30, um: 1, dois: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, cem: 100 };
function numeroDe(t) {
  const d = t.match(/\d+/); if (d) return +d[0];
  const m = t.match(/\b(dezesseis|dezessete|dezoito|dezenove|vinte|trinta)(?: e (um|dois|tres|quatro|cinco|seis|sete|oito|nove))?\b/);
  return m ? NUMS[m[1]] + (m[2] ? NUMS[m[2]] : 0) : null;
}
let falaAtual = null;
function falar(chave, extra = '') {
  const [txt, mp3] = FALAS[chave];
  aviso(extra ? `${txt} ${extra}` : txt);
  $('#voz-resp').textContent = txt;
  speechSynthesis.cancel(); if (falaAtual) falaAtual.pause();
  return new Promise(ok => {
    if (mp3) { falaAtual = new Audio(`audio/voz/${chave}.mp3`); falaAtual.onended = falaAtual.onerror = ok; falaAtual.play().catch(ok); }
    else { const u = new SpeechSynthesisUtterance(txt); u.lang = 'pt-BR'; u.onend = u.onerror = ok; speechSynthesis.speak(u); }
  });
}
function interpretar(frase) {
  const t = ' ' + semAcento(frase).replace(/[.,!?]/g, ' ').replace(/\b(jarvis|xpto|assistente|por favor|ok)\b/g, ' ').replace(/\s+/g, ' ') + ' ';
  const desl = /\b(apag|deslig|fech|desativ|desarm|baix)/.test(t), lig = !desl && /\b(acend|lig|abr|ativ|arm|sub)/.test(t);
  const ids = salasDaFrase(t);
  // falou de um lugar mas não deu para saber qual: melhor perguntar do que mexer na casa toda
  const todos = /\b(todas|todos|tudo|geral|luzes|ares|casa|predio)\b/.test(t);
  const lugarIncerto = !ids.length && !todos && /\b(sala|da|do|na|no)\b/.test(t);
  const cena = n => { const c = CENAS.find(x => x.nome === n); c.f(); aplicarTudo(); };
  // cenas
  if (/\bcinema\b|\bfilme\b/.test(t)) { cena('Cinema'); return 'cena_cinema'; }
  if (/\b(expediente|bom dia|hora de trabalhar)\b/.test(t)) { cena('Expediente'); return 'cena_expediente'; }
  if (/\b(modo|cena) (de )?reuniao\b/.test(t)) { cena('Reunião'); return 'cena_reuniao'; }
  if (/\b(estou saindo|vou sair|saindo|tchau|ate logo)\b/.test(t)) { cena('Saindo'); return 'saindo'; }
  if (/\b(boa noite|modo noite|cena noite)\b/.test(t)) { cena('Noite'); return 'cena_noite'; }
  if (/\b(tudo|todos|geral)\b/.test(t) && desl && !/\bluz|\bluzes/.test(t)) { cena('Apagar tudo'); return 'tudo_off'; }
  // segurança e vista
  if (/\balarme\b/.test(t)) { E.alarme = !desl; aplicarTudo(); return desl ? 'alarme_off' : 'alarme_on'; }
  if (/\b(persiana|cortina)/.test(t)) { E.persianas = desl ? 0 : 100; aplicarTudo(); return desl ? 'persiana_off' : 'persiana_on'; }
  if (/\bteto\b/.test(t)) { if (E.tetoAberto === desl) $('#bt-teto').click(); return desl ? 'teto_off' : 'teto_on'; }
  if (/\b(de dia|modo dia|amanhecer|amanhece)\b/.test(t)) { E.noite = false; aplicarTudo(); return 'dia'; }
  if (/\b(de noite|anoitecer|anoitece|escurece)\b/.test(t)) { E.noite = true; aplicarTudo(); return 'noite'; }
  // TVs
  if (/\b(tv|tvs|televis|telao|tela)/.test(t)) {
    const alvo = telas.filter(x => /telao|camera/.test(t) ? /Telão/.test(x.nome) : /hall/.test(t) ? /Hall/.test(x.nome) : /corredor/.test(t) ? /Corredor/.test(x.nome) : true);
    for (const x of alvo) if (x.ligada === desl) alternarTela(x, true);
    return desl ? 'tv_off' : 'tv_on';
  }
  // portas das salas
  if (/\bporta/.test(t)) {
    const n = numeroDe(t), alvo = n ? portas.filter((p, i) => NOMES_PORTA[i] === 'Sala ' + n) : portas;
    for (const p of alvo) if (p.aberta === desl) alternarPorta(p);
    return desl ? 'porta_off' : 'porta_on';
  }
  // ar-condicionado e temperatura
  const comAr = (ids.length ? ids : todos || !lugarIncerto ? COMODOS.map(c => c.id) : []).filter(id => COMODOS.find(c => c.id === id).ac);
  // número sem o nome da sala ("reunião 1" não é 1 grau)
  const num = numeroDe(ids.reduce((x, id) => APELIDOS[id].reduce((y, ap) => y.split(ap).join(' '), x), t));
  if (!desl && num >= 16 && num <= 30 && /\b(grau|graus|temperatura|ar)\b/.test(t)) {
    if (!comAr.length) return 'nao_entendi';
    for (const id of comAr) Object.assign(E.comodos[id], { ac: true, set: Math.max(16, Math.min(30, num)) });
    aplicarTudo(); return 'temp';
  }
  if (/\b(ar|ares|ar condicionado|ar-condicionado|climatiza)/.test(t)) {
    if (!comAr.length) return 'nao_entendi';
    for (const id of comAr) E.comodos[id].ac = !desl;
    aplicarTudo(); return desl ? 'ar_off' : 'ar_on';
  }
  // luz externa
  if (/\b(externa|poste|postes|de fora|jardim|estacionamento)\b/.test(t)) { E.externa = !desl; aplicarTudo(); return desl ? 'externa_off' : 'externa_on'; }
  // luzes
  if (desl || lig || /\b(luz|luzes|lampada|ilumina)/.test(t)) {
    if (!desl && !lig && !(num && /por ?cento|%/.test(t))) return 'nao_entendi';
    if (!ids.length && !todos) return 'nao_entendi'; // "apaga a luz" sem sala reconhecida não apaga o prédio inteiro
    const alvo = ids.length ? ids : COMODOS.map(c => c.id);
    for (const id of alvo) {
      const s = E.comodos[id]; s.luz = !desl;
      if (num && /por ?cento|%/.test(t)) { s.brilho = Math.max(5, Math.min(100, num)); s.luz = true; }
    }
    if (ids.length === 1) selecionar(ids[0]);
    aplicarTudo();
    return ids.length ? (desl ? 'luz_off' : 'luz_on') : (desl ? 'luzes_off' : 'luzes_on');
  }
  return 'nao_entendi';
}
window.__voz = interpretar; // permite testar digitando no console
const Reconhecedor = window.SpeechRecognition || window.webkitSpeechRecognition;
let ouvindo = false;
$('#bt-voz').onclick = async () => {
  if (!Reconhecedor) { aviso('Comando de voz precisa do Chrome ou do Edge'); return; }
  if (ouvindo) return;
  const caixa = $('#voz'); caixa.classList.add('mostra'); $('#voz-ouvi').textContent = 'Ouvindo…'; $('#voz-resp').textContent = '';
  await falar('ola'); // espera a saudação acabar para o microfone não ouvir a própria voz
  const r = new Reconhecedor(); r.lang = 'pt-BR'; r.interimResults = true; r.maxAlternatives = 1;
  ouvindo = true; $('#bt-voz').classList.add('ouvindo');
  let final = '';
  r.onresult = ev => { const res = ev.results[ev.results.length - 1]; $('#voz-ouvi').textContent = '“' + res[0].transcript + '”'; if (res.isFinal) final = res[0].transcript; };
  r.onerror = ev => { if (ev.error === 'not-allowed') aviso('Libere o microfone no navegador para usar o comando de voz'); };
  r.onend = async () => {
    ouvindo = false; $('#bt-voz').classList.remove('ouvindo');
    if (!final) { $('#voz-ouvi').textContent = 'Não ouvi nada'; setTimeout(() => caixa.classList.remove('mostra'), 2500); return; }
    await falar(interpretar(final));
    setTimeout(() => { if (!ouvindo) caixa.classList.remove('mostra'); }, 3500);
  };
  r.start();
};

/* ---------- Aplicar estado ---------- */
let noiteT = E.noite ? 1 : 0;
function aplicarVidros() {
  for (const m of vidros) { m.userData.op = .2 + (1 - E.persianas / 100) * .7; m.opacity = m.userData.op; }
  if (tetoT > 0) aplicarTeto(tetoT);
}
function aplicarTudo(primeira = false) {
  salvar();
  sonsDaMudanca();
  $('#bt-teto').textContent = E.tetoAberto ? 'Fechar teto' : 'Abrir teto';
  $('#bt-dia').textContent = E.noite ? 'Dia' : 'Noite';
  for (const c of COMODOS) {
    const s = E.comodos[c.id], box = document.getElementById('cm-' + c.id);
    box.querySelector('.lamp').classList.toggle('on', s.luz);
    box.querySelector('.sub').textContent = (s.luz ? `Acesa · ${s.brilho}%` : 'Apagada') + (c.ac ? ` · ${s.ac ? '❄ ' + s.set + '°C' : 'ar desligado'}` : '');
    box.querySelector('[data-acao=brilho]').value = s.brilho; box.querySelector('.v-brilho').textContent = s.brilho + '%';
    box.querySelector('[data-acao=kelvin]').value = s.kelvin; box.querySelector('.v-kelvin').textContent = s.kelvin + 'K';
    if (c.ac) { box.querySelector('.set').textContent = s.set + '°C'; box.querySelector('[data-acao=ac]').classList.toggle('on', s.ac); }
    box.querySelector('.pres-txt').innerHTML = presenca[c.id] ? '<span class="estado-ok">● Presença detectada</span>' : '<span style="color:var(--suave)">○ Vazio</span>';
    const r = RT[c.id].rot;
    r.classList.toggle('on', s.luz);
    r.querySelector('.extra').innerHTML = (s.ac ? ` <span class="ac-ic">❄${s.set}°</span>` : '') + (presenca[c.id] ? ' <span class="pres"></span>' : '');
  }
  document.querySelector('#cm-externa .lamp').classList.toggle('on', E.externa);
  desenharSeguranca();
  aplicarVidros();
  atualizarResumo();
}

function atualizarResumo() {
  let w = 0, acesas = 0;
  for (const c of COMODOS) {
    const s = E.comodos[c.id];
    if (s.luz) { acesas++; w += RT[c.id].area * 9 * s.brilho / 100; }
    if (s.ac) w += 1400;
  }
  if (E.externa) w += 4 * 80;
  const solar = E.noite ? 0 : 3200 + Math.round(Math.sin(Date.now() / 9e4) * 300);
  $('#r-luzes').textContent = acesas;
  $('#r-consumo').textContent = w >= 1000 ? (w / 1000).toFixed(1) + ' kW' : Math.round(w) + ' W';
  $('#r-solar').textContent = solar >= 1000 ? (solar / 1000).toFixed(1) + ' kW' : solar + ' W';
  const ts = Object.values(tempAtual); $('#r-temp').textContent = (ts.reduce((a, b) => a + b, 0) / ts.length).toFixed(1) + '°C';
  const st = document.getElementById('solar-txt'); if (st) st.textContent = E.noite ? 'Sem geração (noite) · bateria 82%' : `Gerando ${(solar / 1000).toFixed(1)} kW · bateria 82%`;
  const d = new Date(); $('#r-hora').textContent = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}
setInterval(() => {
  // o ar-condicionado puxa a temperatura para o valor ajustado
  for (const c of COMODOS) {
    const s = E.comodos[c.id], alvo = s.ac ? s.set : (E.noite ? 22.5 : 26.5);
    tempAtual[c.id] += (alvo - tempAtual[c.id]) * 0.08;
  }
  if (Math.random() < .15) { const c = COMODOS[Math.floor(Math.random() * COMODOS.length)]; presenca[c.id] = !presenca[c.id]; aplicarTudo(); }
  atualizarResumo();
}, 2000);

/* ---------- Loop ---------- */
const v = new THREE.Vector3(), relogio = new THREE.Clock();
function quadro() {
  const dt = Math.min(relogio.getDelta(), .05);
  if (voo) {
    voo.t += dt / voo.dur; const k = suave(Math.min(voo.t, 1));
    camera.position.lerpVectors(voo.p0, voo.p1, k); controls.target.lerpVectors(voo.a0, voo.a1, k);
    if (voo.t >= 1) voo = null;
  }
  controls.update();

  // teto
  const alvoT = E.tetoAberto ? 1 : 0;
  if (tetoT !== alvoT) { tetoT += Math.sign(alvoT - tetoT) * dt / 1.4; tetoT = THREE.MathUtils.clamp(tetoT, 0, 1); aplicarTeto(tetoT); }

  // portas (abrem ~95° para dentro das salas: +rotação em y leva a folha para -z do three = +y do Blender)
  for (const p of portas) {
    p.ang += ((p.aberta ? 1.65 : 0) - p.ang) * Math.min(1, dt * 4);
    p.pivo.rotation.y = p.ang;
  }

  animarAres(dt);

  // dia / noite
  noiteT += ((E.noite ? 1 : 0) - noiteT) * Math.min(1, dt * 3);
  scene.background.copy(CEU_DIA).lerp(CEU_NOITE, noiteT); scene.fog.color.copy(scene.background);
  hemi.intensity = THREE.MathUtils.lerp(1.2, .12, noiteT);
  sol.intensity = THREE.MathUtils.lerp(2.6, 0.04, noiteT);
  scene.environmentIntensity = THREE.MathUtils.lerp(.8, .08, noiteT);
  const fatorLuz = THREE.MathUtils.lerp(.55, 1, noiteT); // luz artificial aparece mais à noite

  for (const c of COMODOS) {
    const s = E.comodos[c.id], r = RT[c.id];
    const alvo = s.luz ? s.brilho / 100 : 0;
    r.nivel += (alvo - r.nivel) * Math.min(1, dt * 6);
    r.cor.copy(kelvinCor(s.kelvin));
    const porLamp = (r.area / r.luzes.length) * 0.9 * r.nivel * fatorLuz;
    for (const L of r.luzes) { L.intensity = porLamp; L.color.copy(r.cor); }
    r.glow.material.color.copy(r.cor);
    r.glow.material.opacity = r.nivel * (.07 + .2 * noiteT) * tetoT;

    // rótulo
    v.copy(r.centro).setY(1.2).project(camera);
    const vis = tetoT > .9 && v.z < 1;
    r.rot.classList.toggle('escondido', !vis);
    if (vis) r.rot.style.left = (v.x * .5 + .5) * innerWidth + 'px', r.rot.style.top = (-v.y * .5 + .5) * innerHeight + 'px';
  }
  for (const L of postes) L.intensity += ((E.externa ? 90 * (0.3 + noiteT) : 0) - L.intensity) * Math.min(1, dt * 5);
  const brilhoLente = postes.length ? postes[0].intensity / (90 * 1.3) : 0;
  for (const m of lentesPoste) m.emissiveIntensity = brilhoLente * 3;

  animarPtz();
  renderer.render(scene, camera);
  requestAnimationFrame(quadro);
}
quadro();

// desloca o centro da imagem para a esquerda, para o painel lateral não cobrir o prédio
function ajustarTela() {
  camera.aspect = innerWidth / innerHeight;
  const painel = innerWidth > 800 ? 354 : 0;
  camera.setViewOffset(innerWidth, innerHeight, painel / 2, 0, innerWidth, innerHeight);
  renderer.setSize(innerWidth, innerHeight);
}
addEventListener('resize', ajustarTela);
ajustarTela();
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
