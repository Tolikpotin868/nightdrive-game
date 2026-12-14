import * as THREE from 'three';

const canvas = document.querySelector('#game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x07101a);
scene.fog = new THREE.FogExp2(0x09131d, 0.0042);

const camera = new THREE.PerspectiveCamera(52, innerWidth / innerHeight, 0.1, 1600);
const clock = new THREE.Clock();
const keys = {};
window.addEventListener('keydown', e => {
  keys[e.code] = true;
  if (e.code === 'KeyC') cameraMode = (cameraMode + 1) % 4;
  if (e.code === 'KeyR') resetCar();
});
window.addEventListener('keyup', e => keys[e.code] = false);

// Sky dome
const sky = new THREE.Mesh(
  new THREE.SphereGeometry(700, 32, 16),
  new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: { top: { value: new THREE.Color(0x0b1b2d) }, bottom: { value: new THREE.Color(0x02050a) } },
    vertexShader: 'varying vec3 vPos; void main(){vPos=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
    fragmentShader: 'uniform vec3 top; uniform vec3 bottom; varying vec3 vPos; void main(){float h=smoothstep(-150.0,260.0,vPos.y);gl_FragColor=vec4(mix(bottom,top,h),1.0);}'
  })
);
scene.add(sky);

const hemi = new THREE.HemisphereLight(0x789dc0, 0x090b0c, 1.8);
scene.add(hemi);
const moonLight = new THREE.DirectionalLight(0xbdd5ee, 2.5);
moonLight.position.set(-140, 220, 80);
moonLight.castShadow = true;
moonLight.shadow.mapSize.set(2048, 2048);
moonLight.shadow.camera.left = moonLight.shadow.camera.bottom = -220;
moonLight.shadow.camera.right = moonLight.shadow.camera.top = 220;
scene.add(moonLight);
const moon = new THREE.Mesh(new THREE.SphereGeometry(12, 24, 12), new THREE.MeshBasicMaterial({ color: 0xddeeff }));
moon.position.set(-220, 190, -330);
scene.add(moon);

// Environment
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(900, 900),
  new THREE.MeshStandardMaterial({ color: 0x11191a, roughness: 0.92 })
);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

const roadMat = new THREE.MeshPhysicalMaterial({
  color: 0x17191b, roughness: 0.28, metalness: 0.28,
  clearcoat: 0.72, clearcoatRoughness: 0.16
});
const blockMat = new THREE.MeshStandardMaterial({ color: 0x252b2e, roughness: 0.82 });
const buildingBoxes = [];

function addRoadStrip(x, z, w, d) {
  const road = new THREE.Mesh(new THREE.PlaneGeometry(w, d), roadMat);
  road.rotation.x = -Math.PI / 2;
  road.position.set(x, 0.018, z);
  road.receiveShadow = true;
  scene.add(road);
}

// Wide avenue grid
for (let p = -280; p <= 280; p += 56) {
  addRoadStrip(p, 0, 22, 640);
  addRoadStrip(0, p, 640, 22);
}

function laneLine(x, z, horizontal) {
  const line = new THREE.Mesh(
    new THREE.PlaneGeometry(horizontal ? 4.5 : 0.15, horizontal ? 0.15 : 4.5),
    new THREE.MeshBasicMaterial({ color: 0xe6d7a0 })
  );
  line.rotation.x = -Math.PI / 2;
  line.position.set(x, 0.035, z);
  scene.add(line);
}
for (let p = -280; p <= 280; p += 56) {
  for (let q = -300; q <= 300; q += 9) {
    laneLine(p - 2.8, q, false);
    laneLine(p + 2.8, q, false);
    laneLine(q, p - 2.8, true);
    laneLine(q, p + 2.8, true);
  }
}

function addBuilding(x, z, w, d, h) {
  const tones = [0x252d34, 0x1b252d, 0x30353b, 0x182129];
  const mat = new THREE.MeshStandardMaterial({ color: tones[Math.floor(Math.random() * tones.length)], roughness: 0.65, metalness: 0.22 });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.set(x, h / 2, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  scene.add(mesh);
  buildingBoxes.push({ x, z, w, d });

  const sideCanvas = document.createElement('canvas');
  sideCanvas.width = 128;
  sideCanvas.height = 256;
  const ctx = sideCanvas.getContext('2d');
  ctx.fillStyle = '#151d23';
  ctx.fillRect(0, 0, 128, 256);
  for (let yy = 12; yy < 250; yy += 18) {
    for (let xx = 8; xx < 120; xx += 16) {
      const lit = Math.random() > 0.52;
      ctx.fillStyle = lit ? (Math.random() > 0.7 ? '#e8c28b' : '#66a6c5') : '#0a1015';
      ctx.fillRect(xx, yy, 8, 7);
    }
  }
  const texture = new THREE.CanvasTexture(sideCanvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const windowWall = new THREE.Mesh(
    new THREE.PlaneGeometry(w * 0.94, h * 0.94),
    new THREE.MeshStandardMaterial({ map: texture, emissive: 0x1d3340, emissiveMap: texture, emissiveIntensity: 0.42, roughness: 0.42 })
  );
  windowWall.position.set(x, h / 2, z + d / 2 + 0.02);
  scene.add(windowWall);

  if (h > 38 && Math.random() > 0.5) {
    const color = Math.random() > 0.5 ? 0xff2f5b : 0x20bdf5;
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(Math.min(w * 0.7, 12), 2.2),
      new THREE.MeshBasicMaterial({ color })
    );
    sign.position.set(x, h * 0.68, z + d / 2 + 0.04);
    scene.add(sign);
  }
}

for (let gx = -252; gx <= 252; gx += 56) {
  for (let gz = -252; gz <= 252; gz += 56) {
    if (Math.abs(gx) < 28 && Math.abs(gz) < 28) continue;
    const w = 26 + Math.random() * 8;
    const d = 26 + Math.random() * 8;
    const downtown = 1 - Math.min(1, Math.hypot(gx, gz) / 300);
    const h = 18 + downtown * 70 + Math.random() * 38;
    addBuilding(gx, gz, w, d, h);
  }
}

// Street lamps
for (let p = -224; p <= 224; p += 56) {
  for (const side of [-1, 1]) {
    for (let n = -2; n <= 2; n++) {
      const lamp = new THREE.Group();
      const post = new THREE.Mesh(new THREE.CylinderGeometry(.07, .11, 5.8, 8), blockMat);
      post.position.y = 2.9;
      lamp.add(post);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(.22, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffd7a0 }));
      bulb.position.y = 5.8;
      lamp.add(bulb);
      lamp.position.set(p + n * 10, 0, p * 0.05 + side * 14);
      scene.add(lamp);
      const light = new THREE.PointLight(0xffb66d, 7, 24, 2);
      light.position.copy(lamp.position).add(new THREE.Vector3(0, 5.8, 0));
      scene.add(light);
    }
  }
}

const carData = [
  { name: 'SPECTER GT', type: 'SPORT', color: 0xb51e2f, top: 72 },
  { name: 'RYUJIN JDM', type: 'JDM', color: 0x125ca4, top: 78 },
  { name: 'APEX RS', type: 'GERMAN', color: 0xd6d8dc, top: 82 },
  { name: 'VOLT X', type: 'HYPERCAR', color: 0xd6a400, top: 92 },
  { name: 'NIGHTROAD', type: 'SUPERCAR', color: 0x4a7e58, top: 88 },
  { name: 'PHANTOM AWD', type: 'AWD', color: 0x6d7480, top: 84 }
];

let activeCar = 0;
const car = new THREE.Group();
scene.add(car);
let wheels = [];
let bodyMaterials = [];

function extrudedProfile(points, depth, bevel, material) {
  const shape = new THREE.Shape();
  shape.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) shape.lineTo(points[i][0], points[i][1]);
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel, bevelSegments: 2, bevelSize: 0.08, bevelThickness: 0.08 });
  geometry.translate(0, 0, -depth / 2);
  const mesh = new THREE.Mesh(geometry, material);
  return mesh;
}

function buildCar(index) {
  while (car.children.length) car.remove(car.children[0]);
  wheels = [];
  bodyMaterials = [];
  const data = carData[index];
  const paint = new THREE.MeshPhysicalMaterial({
    color: data.color, metalness: 0.82, roughness: 0.16,
    clearcoat: 1, clearcoatRoughness: 0.07
  });
  bodyMaterials.push(paint);
  const carbon = new THREE.MeshStandardMaterial({ color: 0x090b0d, roughness: 0.28, metalness: 0.55 });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x101923, roughness: 0.08, metalness: 0.35, transparent: true, opacity: 0.88 });

  const body = extrudedProfile([
    [-2.25, 0.46], [-2.12, 0.86], [-1.55, 1.12], [1.35, 1.12],
    [2.05, 0.82], [2.28, 0.48], [1.95, 0.34], [-1.95, 0.34]
  ], 1.95, true, paint);
  body.castShadow = true;
  car.add(body);

  const cabin = extrudedProfile([
    [-1.12, 1.08], [-0.72, 1.62], [0.55, 1.65], [1.18, 1.1]
  ], 1.58, true, glass);
  cabin.castShadow = true;
  car.add(cabin);

  const splitter = new THREE.Mesh(new THREE.BoxGeometry(.22, .12, 2.05), carbon);
  splitter.position.set(-2.18, .42, 0);
  car.add(splitter);
  const diffuser = splitter.clone();
  diffuser.position.set(2.15, .42, 0);
  car.add(diffuser);

  const headLight = new THREE.MeshBasicMaterial({ color: 0xcdeeff });
  const tailLight = new THREE.MeshBasicMaterial({ color: 0xff202f });
  for (const z of [-.72, .72]) {
    const head = new THREE.Mesh(new THREE.BoxGeometry(.08, .12, .58), headLight);
    head.position.set(-2.29, .78, z);
    car.add(head);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(.08, .14, .58), tailLight);
    tail.position.set(2.29, .78, z);
    car.add(tail);
  }

  for (const x of [-1.35, 1.35]) {
    for (const z of [-1.42, 1.42]) {
      const wheel = new THREE.Group();
      const tire = new THREE.Mesh(new THREE.CylinderGeometry(.48, .48, .34, 24), carbon);
      tire.rotation.z = Math.PI / 2;
      tire.castShadow = true;
      wheel.add(tire);
      const rim = new THREE.Mesh(
        new THREE.CylinderGeometry(.29, .29, .36, 10),
        new THREE.MeshStandardMaterial({ color: 0xbec5ca, roughness: .14, metalness: .95 })
      );
      rim.rotation.z = Math.PI / 2;
      wheel.add(rim);
      wheel.position.set(z < 0 ? x : x, .48, z);
      car.add(wheel);
      wheels.push(wheel);
    }
  }

  const spoiler = new THREE.Mesh(new THREE.BoxGeometry(.12, .09, 1.9), carbon);
  spoiler.position.set(1.78, 1.38, 0);
  car.add(spoiler);
  car.traverse(o => { if (o.isMesh) o.receiveShadow = true; });
}
buildCar(activeCar);

// Traffic
const traffic = [];
for (let i = 0; i < 22; i++) {
  const horizontal = Math.random() > .5;
  const laneBase = (Math.floor(Math.random() * 10) - 5) * 56;
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: [0x39434b, 0x7a171f, 0x9ba1a5, 0x1c3150, 0x252525][i % 5], roughness: .25, metalness: .55 });
  const box = new THREE.Mesh(new THREE.BoxGeometry(1.9, .62, 3.8), mat);
  box.position.y = .68;
  box.castShadow = true;
  group.add(box);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.45, .48, 1.7), new THREE.MeshStandardMaterial({ color: 0x101820, roughness: .12, metalness: .4 }));
  roof.position.set(0, 1.2, -.1);
  group.add(roof);
  if (horizontal) {
    group.position.set((Math.random() - .5) * 560, 0, laneBase + (Math.random() > .5 ? 3 : -3));
    group.rotation.y = Math.PI / 2;
  } else {
    group.position.set(laneBase + (Math.random() > .5 ? 3 : -3), 0, (Math.random() - .5) * 560);
  }
  scene.add(group);
  traffic.push({ group, horizontal, dir: Math.random() > .5 ? 1 : -1, speed: 5 + Math.random() * 9 });
}

// Rain and tire smoke
const rainCount = 1800;
const rainPositions = new Float32Array(rainCount * 3);
for (let i = 0; i < rainCount; i++) {
  rainPositions[i * 3] = (Math.random() - .5) * 260;
  rainPositions[i * 3 + 1] = Math.random() * 90;
  rainPositions[i * 3 + 2] = (Math.random() - .5) * 260;
}
const rainGeo = new THREE.BufferGeometry();
rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPositions, 3));
const rain = new THREE.Points(rainGeo, new THREE.PointsMaterial({ color: 0x9bc1d4, size: .11, transparent: true, opacity: .62 }));
scene.add(rain);

const smoke = [];
function spawnSmoke() {
  if (smoke.length > 80) return;
  const m = new THREE.Mesh(
    new THREE.SphereGeometry(.18 + Math.random() * .12, 6, 5),
    new THREE.MeshBasicMaterial({ color: 0xdde3e5, transparent: true, opacity: .28 })
  );
  m.position.copy(car.position).add(new THREE.Vector3((Math.random()-.5)*1.8, .42, (Math.random()-.5)*1.2));
  scene.add(m);
  smoke.push({ mesh: m, life: 1 });
}

// Race checkpoints
const checkpoints = [];
for (let i = 0; i < 8; i++) {
  const a = i / 8 * Math.PI * 2;
  checkpoints.push(new THREE.Vector3(Math.sin(a) * 168, 2.2, Math.cos(a) * 168));
}
const checkpointMeshes = [];
checkpoints.forEach((p, i) => {
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(6.5, .25, 8, 32),
    new THREE.MeshBasicMaterial({ color: i ? 0x32baf2 : 0xff3d22, transparent: true, opacity: .85 })
  );
  ring.position.copy(p);
  ring.rotation.x = Math.PI / 2;
  scene.add(ring);
  checkpointMeshes.push(ring);
});

const carGrid = document.querySelector('#carGrid');
carData.forEach((d, i) => {
  const btn = document.createElement('button');
  btn.className = 'car-option' + (i === 0 ? ' active' : '');
  btn.innerHTML = `<small>${d.type}</small><strong>${d.name}</strong><span class="car-silhouette" style="--paint:#${d.color.toString(16).padStart(6, '0')}"></span>`;
  btn.onclick = () => {
    activeCar = i;
    document.querySelectorAll('.car-option').forEach(x => x.classList.remove('active'));
    btn.classList.add('active');
    buildCar(i);
  };
  carGrid.appendChild(btn);
});
document.querySelectorAll('.swatches button').forEach(btn => {
  btn.onclick = () => bodyMaterials.forEach(m => m.color.set(btn.dataset.color));
});

let speed = 0;
let heading = 0;
let steering = 0;
let damage = 100;
let cameraMode = 0;
let raceActive = false;
let raceIndex = 0;
let raceStart = 0;
const pos = new THREE.Vector3(0, 0, 12);
resetCar();

function resetCar() {
  pos.set(0, 0, 12);
  speed = 0;
  heading = 0;
  steering = 0;
  damage = 100;
  car.position.copy(pos);
  car.rotation.set(0, 0, 0);
}

function collideBuilding() {
  for (const b of buildingBoxes) {
    if (Math.abs(pos.x - b.x) < b.w / 2 + 1.2 && Math.abs(pos.z - b.z) < b.d / 2 + 1.2) {
      speed *= -.22;
      pos.x -= Math.sin(heading) * 1.4;
      pos.z -= Math.cos(heading) * 1.4;
      damage = Math.max(0, damage - 3);
      document.querySelector('#flash').style.opacity = '.22';
      setTimeout(() => document.querySelector('#flash').style.opacity = '0', 75);
      return;
    }
  }
}

function startRace(type) {
  raceActive = true;
  raceIndex = 0;
  raceStart = performance.now();
  resetCar();
  document.querySelector('#racePanel').classList.add('show');
  document.querySelector('#raceType').textContent = type === 'TIME' ? 'ЗАЕЗД НА ВРЕМЯ' : 'УЛИЧНАЯ ГОНОЧНАЯ ПРОГРАММА';
  document.querySelector('#raceName').textContent = type === 'TIME' ? 'NIGHT LAP' : 'MIDNIGHT EXPRESS';
  const countdown = document.querySelector('#countdown');
  countdown.style.opacity = '1';
  countdown.textContent = '3';
  setTimeout(() => countdown.textContent = '2', 700);
  setTimeout(() => countdown.textContent = '1', 1400);
  setTimeout(() => countdown.textContent = 'GO', 2100);
  setTimeout(() => countdown.style.opacity = '0', 2700);
}

document.querySelector('#raceBtn').onclick = () => startRace('RACE');
document.querySelector('#timeBtn').onclick = () => startRace('TIME');
document.querySelector('#driveBtn').onclick = () => { raceActive = false; document.querySelector('#racePanel').classList.remove('show'); };
document.querySelector('#freeBtn').onclick = () => { raceActive = false; document.querySelector('#racePanel').classList.remove('show'); };
document.querySelector('#garageBtn').onclick = () => document.querySelector('#garageModal').classList.add('open');
document.querySelector('#closeGarage').onclick = () => document.querySelector('#garageModal').classList.remove('open');
document.querySelector('#cameraBtn').onclick = () => cameraMode = (cameraMode + 1) % 4;
document.querySelector('#weatherBtn').onclick = () => {
  rain.visible = !rain.visible;
  scene.fog.density = rain.visible ? .0042 : .0018;
  document.querySelector('#weatherBtn').textContent = rain.visible ? 'ПОГОДА: ДОЖДЬ' : 'ПОГОДА: ЯСНО';
};

const rpmBars = document.querySelector('#rpmBars');
for (let i = 0; i < 16; i++) rpmBars.appendChild(document.createElement('i'));

function updatePhysics(dt) {
  const accelerate = keys.KeyW || keys.ArrowUp;
  const brake = keys.KeyS || keys.ArrowDown;
  const left = keys.KeyA || keys.ArrowLeft;
  const right = keys.KeyD || keys.ArrowRight;
  const topSpeed = carData[activeCar].top;
  if (accelerate) speed += (topSpeed * .95 - speed) * dt * .34;
  if (brake) speed -= (speed > 2 ? 40 : 18) * dt;
  if (!accelerate && !brake) speed *= Math.pow(.985, dt * 60);
  speed = THREE.MathUtils.clamp(speed, -18, topSpeed);

  const steerInput = (left ? 1 : 0) - (right ? 1 : 0);
  steering = THREE.MathUtils.lerp(steering, steerInput, dt * 5.5);
  if (Math.abs(speed) > .5) heading += steering * dt * (1.65 - Math.min(.8, Math.abs(speed) / 110));
  pos.x += Math.sin(heading) * speed * dt;
  pos.z += Math.cos(heading) * speed * dt;
  collideBuilding();
  pos.x = THREE.MathUtils.clamp(pos.x, -290, 290);
  pos.z = THREE.MathUtils.clamp(pos.z, -290, 290);
  car.position.copy(pos);
  car.rotation.y = heading;

  wheels.forEach((wheel, i) => {
    wheel.rotation.x -= speed * dt * 2;
    if (i < 2) wheel.rotation.y = -steering * .34;
  });
  if (Math.abs(steering) > .48 && Math.abs(speed) > 20 && accelerate) spawnSmoke();

  traffic.forEach(t => {
    if (t.horizontal) {
      t.group.position.x += t.dir * t.speed * dt;
      if (Math.abs(t.group.position.x) > 300) t.group.position.x = -t.dir * 300;
    } else {
      t.group.position.z += t.dir * t.speed * dt;
      if (Math.abs(t.group.position.z) > 300) t.group.position.z = -t.dir * 300;
    }
  });
  rain.position.copy(pos);

  for (let i = smoke.length - 1; i >= 0; i--) {
    const s = smoke[i];
    s.life -= dt;
    s.mesh.position.y += dt * .35;
    s.mesh.scale.setScalar(1 + (1 - s.life) * 2);
    s.mesh.material.opacity = Math.max(0, s.life * .28);
    if (s.life <= 0) { scene.remove(s.mesh); smoke.splice(i, 1); }
  }
}

function updateCamera(dt) {
  let desired;
  if (cameraMode === 0) desired = new THREE.Vector3(pos.x - Math.sin(heading) * 10.5, pos.y + 4.5, pos.z - Math.cos(heading) * 10.5);
  else if (cameraMode === 1) desired = new THREE.Vector3(pos.x - Math.sin(heading) * .18, pos.y + 1.55, pos.z - Math.cos(heading) * .18);
  else if (cameraMode === 2) desired = new THREE.Vector3(pos.x - Math.sin(heading) * 2.8, pos.y + 1.05, pos.z - Math.cos(heading) * 2.8);
  else desired = new THREE.Vector3(pos.x - Math.sin(heading) * 17, pos.y + 7.5, pos.z - Math.cos(heading) * 17);
  camera.position.lerp(desired, 1 - Math.pow(.025, dt));
  const look = new THREE.Vector3(pos.x + Math.sin(heading) * (cameraMode === 1 ? 20 : 7), pos.y + (cameraMode === 1 ? 1.35 : 2), pos.z + Math.cos(heading) * (cameraMode === 1 ? 20 : 7));
  camera.lookAt(look);
}

const minimap = document.querySelector('#minimap');
const mctx = minimap.getContext('2d');
function drawMinimap() {
  const w = 220;
  mctx.clearRect(0, 0, w, w);
  mctx.save();
  mctx.translate(w / 2, w / 2);
  mctx.rotate(-heading);
  mctx.fillStyle = 'rgba(8,12,15,.96)';
  mctx.fillRect(-w, -w, w * 2, w * 2);
  mctx.strokeStyle = 'rgba(170,190,200,.16)';
  mctx.lineWidth = 7;
  for (let p = -280; p <= 280; p += 56) {
    mctx.beginPath(); mctx.moveTo(p - pos.x, -230 - pos.z); mctx.lineTo(p - pos.x, 230 - pos.z); mctx.stroke();
    mctx.beginPath(); mctx.moveTo(-230 - pos.x, p - pos.z); mctx.lineTo(230 - pos.x, p - pos.z); mctx.stroke();
  }
  if (raceActive) {
    const cp = checkpoints[raceIndex];
    if (cp) { mctx.fillStyle = '#35c1ff'; mctx.beginPath(); mctx.arc(cp.x - pos.x, cp.z - pos.z, 6, 0, Math.PI * 2); mctx.fill(); }
  }
  mctx.fillStyle = '#ff4b31';
  mctx.beginPath(); mctx.moveTo(0, -9); mctx.lineTo(6, 7); mctx.lineTo(-6, 7); mctx.closePath(); mctx.fill();
  mctx.restore();
}

function updateRace() {
  if (!raceActive) return;
  const cp = checkpoints[raceIndex];
  if (cp && pos.distanceTo(cp) < 10) {
    raceIndex++;
    if (raceIndex >= checkpoints.length) {
      raceActive = false;
      document.querySelector('#racePanel').classList.remove('show');
      const money = document.querySelector('#money');
      money.textContent = '₽ 53,250';
      document.querySelector('#rep').textContent = 'LVL 08';
    }
  }
}

function updateUI() {
  const kmh = Math.round(Math.abs(speed) * 3.15);
  document.querySelector('#speed').textContent = String(kmh).padStart(3, '0');
  const gear = kmh < 4 ? 1 : Math.min(6, Math.floor(kmh / 31) + 1);
  document.querySelector('#gear').textContent = gear;
  document.querySelectorAll('.rpm-bars i').forEach((b, i) => b.classList.toggle('on', i < 3 + ((kmh % 31) / 31) * 12));
  document.querySelector('#damageBar').style.width = damage + '%';
  document.querySelector('#damageBar').style.background = damage > 35 ? '#dce4e8' : '#ff3d22';
  if (raceActive) {
    const elapsed = performance.now() - raceStart;
    const m = Math.floor(elapsed / 60000);
    const s = Math.floor(elapsed / 1000) % 60;
    const ms = Math.floor(elapsed % 1000);
    document.querySelector('#timer').textContent = `${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}.${String(ms).padStart(3,'0')}`;
    document.querySelector('#checkpoint').textContent = `${raceIndex} / ${checkpoints.length}`;
    document.querySelector('#raceProgress').style.width = `${raceIndex / checkpoints.length * 100}%`;
  }
  drawMinimap();
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), .033);
  updatePhysics(dt);
  updateCamera(dt);
  updateRace();
  updateUI();
  if (rain.visible) {
    const arr = rain.geometry.attributes.position.array;
    for (let i = 1; i < arr.length; i += 3) {
      arr[i] -= dt * 48;
      if (arr[i] < 0) arr[i] = 90;
    }
    rain.geometry.attributes.position.needsUpdate = true;
  }
  renderer.render(scene, camera);
}
animate();

window.addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
