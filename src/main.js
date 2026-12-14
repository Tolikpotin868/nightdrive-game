import * as THREE from 'three';

const canvas = document.querySelector('#game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.35;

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

const hemi = new THREE.HemisphereLight(0x789dc0, 0x090b0c, 2.5);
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

const reflectionCanvas = document.createElement('canvas');
reflectionCanvas.width = 512;
reflectionCanvas.height = 256;
const reflectionContext = reflectionCanvas.getContext('2d');
const reflectionGradient = reflectionContext.createLinearGradient(0, 0, 0, 256);
reflectionGradient.addColorStop(0, '#14243f');
reflectionGradient.addColorStop(.48, '#343754');
reflectionGradient.addColorStop(1, '#10131c');
reflectionContext.fillStyle = reflectionGradient;
reflectionContext.fillRect(0, 0, 512, 256);
for (const [x, color, width] of [[74, '#1deaff', 14], [182, '#ff338d', 24], [326, '#ffcb45', 12], [438, '#35caff', 18]]) {
  const glow = reflectionContext.createLinearGradient(x - width, 0, x + width, 0);
  glow.addColorStop(0, 'transparent');
  glow.addColorStop(.5, color);
  glow.addColorStop(1, 'transparent');
  reflectionContext.fillStyle = glow;
  reflectionContext.fillRect(x - width, 0, width * 2, 256);
}
const reflectionMap = new THREE.CanvasTexture(reflectionCanvas);
reflectionMap.mapping = THREE.EquirectangularReflectionMapping;
reflectionMap.colorSpace = THREE.SRGBColorSpace;
scene.environment = reflectionMap;
scene.environmentIntensity = .75;

// Biome-specific world, track and scenery.
const world = new THREE.Group();
scene.add(world);
const buildingBoxes = [];
const traffic = [];
const roadMarkMaterials = new Map();
let currentLevel = 'neon';
let trackCurve;
let checkpoints = [];
let checkpointMeshes = [];
const roadMat = new THREE.MeshPhysicalMaterial({ color: 0x202126, roughness: .2, metalness: .28, clearcoat: 1, clearcoatRoughness: .08 });
const trackSpecs = {
  neon: {
    name: 'NEON CITY', sky: 0x102343, horizon: 0x35123b, fog: 0x1a1831, ground: 0x151824, road: 0x34313f, fogDensity: .0025,
    hemi: 0x74d9ff, sun: 0x3c9bff, points: [[0,12],[0,80],[28,140],[105,178],[155,245],[118,325],[35,350],[-60,324],[-125,268],[-135,190],[-88,120],[-20,82]],
  },
  sunset: {
    name: 'SUNSET CANYON', sky: 0x6da9d1, horizon: 0xffb179, fog: 0xf1a58f, ground: 0x9a634e, road: 0x33303c, fogDensity: .0016,
    hemi: 0xffc7a2, sun: 0xff875c, points: [[0,12],[0,95],[18,165],[72,220],[150,252],[195,315],[160,390],[75,415],[-15,375],[-82,300],[-95,220],[-52,132]],
  },
  frost: {
    name: 'FROST RUN', sky: 0x78b5e8, horizon: 0xd8efff, fog: 0xb6d5e8, ground: 0xd3e6ee, road: 0x718493, fogDensity: .0018,
    hemi: 0xd2f2ff, sun: 0xeaf7ff, points: [[0,12],[0,95],[-35,155],[-105,220],[-145,290],[-110,365],[-30,405],[60,380],[118,312],[95,235],[42,165],[-10,100]],
  },
  desert: {
    name: 'DESERT LOOP', sky: 0x63b5ef, horizon: 0xffb176, fog: 0xe8a878, ground: 0xd59a58, road: 0x373746, fogDensity: .0014,
    hemi: 0xffdfae, sun: 0xffbd66, points: [[0,12],[0,90],[55,155],[130,174],[185,230],[160,305],[90,354],[5,342],[-65,300],[-110,235],[-92,165],[-42,100]],
  }
};

function disposeWorld() {
  const geometries = new Set();
  const materials = new Set();
  const textures = new Set();
  world.traverse(object => {
    if (!object.isMesh) return;
    geometries.add(object.geometry);
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      materials.add(material);
      for (const value of Object.values(material)) if (value?.isTexture) textures.add(value);
    }
  });
  world.clear();
  geometries.forEach(item => item.dispose());
  materials.forEach(item => item.dispose());
  textures.forEach(item => item.dispose());
  roadMarkMaterials.clear();
  buildingBoxes.length = 0;
  traffic.length = 0;
  checkpointMeshes.forEach(mesh => scene.remove(mesh));
  checkpointMeshes = [];
}

function addGround(color) {
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(1000, 1000),
    new THREE.MeshStandardMaterial({ color, roughness: currentLevel === 'neon' ? .38 : .92 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -.12;
  ground.receiveShadow = true;
  world.add(ground);
}

function addTrackPlane(position, tangent, width, length, material, yOffset = 0) {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, length), material);
  const alignToGround = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0)
  );
  const yaw = new THREE.Quaternion().setFromAxisAngle(
    new THREE.Vector3(0, 1, 0), Math.atan2(-tangent.x, -tangent.z)
  );
  mesh.quaternion.copy(yaw).multiply(alignToGround);
  mesh.position.copy(position);
  mesh.position.y += yOffset;
  mesh.receiveShadow = true;
  world.add(mesh);
  return mesh;
}

function addRoadMark(position, tangent, width, length, color, y = .055) {
  const key = Number(color);
  if (!roadMarkMaterials.has(key)) roadMarkMaterials.set(key, new THREE.MeshBasicMaterial({ color: key }));
  const markMat = roadMarkMaterials.get(key);
  addTrackPlane(position, tangent, width, length, markMat, y);
}

function addTrack() {
  const points = trackSpecs[currentLevel].points.map(([x, z]) => new THREE.Vector3(x, 0, z));
  trackCurve = new THREE.CatmullRomCurve3(points, true, 'catmullrom', .18);
  roadMat.color.setHex(trackSpecs[currentLevel].road);
  roadMat.roughness = currentLevel === 'neon' ? .14 : currentLevel === 'frost' ? .3 : .68;
  roadMat.metalness = currentLevel === 'neon' || currentLevel === 'frost' ? .48 : .12;
  roadMat.clearcoat = currentLevel === 'neon' || currentLevel === 'frost' ? 1 : .25;
  const sampleCount = 100;
  const step = 1 / sampleCount;
  for (let i = 0; i < sampleCount; i++) {
    const t = (i + .5) * step;
    const p = trackCurve.getPointAt(t);
    const tangent = trackCurve.getTangentAt(t).normalize();
    const segmentLength = trackCurve.getLength() * step + .8;
    addTrackPlane(p, tangent, 19, segmentLength, roadMat, .035);
    for (const side of [-1, 1]) {
      const offset = new THREE.Vector3(tangent.z, 0, -tangent.x).multiplyScalar(side * 10.1);
      const edge = p.clone().add(offset);
      const curbColor = i % 2 ? 0xf3e9db : 0xd44b54;
      addRoadMark(edge, tangent, 1.05, segmentLength, currentLevel === 'frost' ? 0xdaf6ff : curbColor, .045);
    }
    if (i % 3 === 0) {
      const center = p.clone();
      addRoadMark(center, tangent, .18, segmentLength * .55, 0xf5ebcf, .052);
    }
  }
  checkpoints = [];
  for (let i = 0; i < 8; i++) {
    const t = (i + 1) / 9;
    const point = trackCurve.getPointAt(t);
    point.y = 2.8;
    checkpoints.push(point);
    const tangent = trackCurve.getTangentAt(t).normalize();
    const gate = new THREE.Mesh(
      new THREE.TorusGeometry(8, .26, 8, 48),
      new THREE.MeshBasicMaterial({ color: i === 0 ? 0xffe66d : 0x5de9ff, emissive: 0x18394a })
    );
    gate.position.copy(point);
    gate.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), tangent);
    world.add(gate);
    checkpointMeshes.push(gate);
  }
}

function addArch(z, colorA = 0xff4a83, colorB = 0x36eaff) {
  const group = new THREE.Group();
  const arch = new THREE.Mesh(
    new THREE.TorusGeometry(12, .32, 8, 48, Math.PI),
    new THREE.MeshBasicMaterial({ color: colorA })
  );
  arch.position.y = 1.3;
  group.add(arch);
  const bar = new THREE.Mesh(new THREE.BoxGeometry(24, .24, .28), new THREE.MeshBasicMaterial({ color: colorB }));
  bar.position.y = 1.7;
  group.add(bar);
  group.position.z = z;
  world.add(group);
}

function addBuilding(x, z, width, depth, height, accent) {
  const colors = [0x1b2635, 0x202536, 0x293044, 0x182832];
  const building = new THREE.Mesh(
    new THREE.BoxGeometry(width, height, depth),
    new THREE.MeshStandardMaterial({ color: colors[Math.floor(Math.random() * colors.length)], roughness: .58, metalness: .3 })
  );
  building.position.set(x, height / 2, z);
  building.castShadow = true;
  building.receiveShadow = true;
  world.add(building);
  buildingBoxes.push({ x, z, w: width, d: depth });

  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(width * .86, height * .88),
    new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: .12, side: THREE.DoubleSide })
  );
  face.position.set(x, height / 2, z + depth / 2 + .02);
  world.add(face);
  for (let floor = 4; floor < height - 3; floor += 5) {
    for (let col = -1; col <= 1; col++) {
      const windowMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(2.5, 3.1),
        new THREE.MeshBasicMaterial({ color: Math.random() > .4 ? 0xffcf78 : Math.random() > .5 ? 0x54f1ff : 0xff48b4 })
      );
      windowMesh.position.set(x + col * width * .26, floor, z + depth / 2 + .05);
      world.add(windowMesh);
    }
  }
  if (height > 30) {
    const sign = new THREE.Mesh(new THREE.BoxGeometry(width * .7, 2.2, .28), new THREE.MeshBasicMaterial({ color: accent }));
    sign.position.set(x, height * .68, z + depth / 2 + .18);
    world.add(sign);
    for (const side of [-1, 1]) {
      const trim = new THREE.Mesh(new THREE.BoxGeometry(.12, height * .74, .16), new THREE.MeshBasicMaterial({ color: accent }));
      trim.position.set(x + side * width * .43, height * .5, z + depth / 2 + .1);
      world.add(trim);
    }
  }
}

function addLowPolyRidge(x, z, size, height, color) {
  const ridge = new THREE.Mesh(
    new THREE.IcosahedronGeometry(size, 0),
    new THREE.MeshStandardMaterial({ color, roughness: .94, flatShading: true })
  );
  ridge.scale.y = height / size;
  ridge.position.set(x, height * .42, z);
  ridge.rotation.y = Math.random() * Math.PI;
  ridge.castShadow = true;
  ridge.receiveShadow = true;
  world.add(ridge);
}

function addCactus(x, z, scale, color) {
  const cactus = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({ color, roughness: .78, flatShading: true });
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(.48, .58, 4.6, 7), material);
  stem.position.y = 2.3;
  cactus.add(stem);
  for (const side of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(.25, .31, 2.1, 7), material);
    arm.position.set(side * .75, 2.2, 0);
    arm.rotation.z = side * -.28;
    cactus.add(arm);
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(.25, .25, 1.4, 7), material);
    tip.position.set(side * 1.12, 3.15, 0);
    cactus.add(tip);
  }
  cactus.position.set(x, 0, z);
  cactus.scale.setScalar(scale);
  world.add(cactus);
}

function addCloud(x, y, z, color, scale = 1) {
  const cloud = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({ color, roughness: 1, flatShading: true });
  for (let i = 0; i < 6; i++) {
    const puff = new THREE.Mesh(
      new THREE.IcosahedronGeometry(3 + Math.random() * 3, 1),
      material
    );
    puff.position.set((i - 2.5) * 4.2, Math.random() * 2.2, Math.sin(i * 2) * 2);
    puff.scale.y = .48 + Math.random() * .22;
    cloud.add(puff);
  }
  cloud.position.set(x, y, z);
  cloud.scale.setScalar(scale);
  world.add(cloud);
}

function makeTraffic() {
  for (let i = 0; i < 10; i++) {
    const group = new THREE.Group();
    const paint = new THREE.MeshStandardMaterial({ color: [0x26c4e7,0xd64666,0xe5bd59,0x7f91ac][i % 4], metalness: .7, roughness: .23 });
    const shell = new THREE.Mesh(new THREE.BoxGeometry(1.8, .65, 3.8), paint);
    shell.position.y = .67;
    group.add(shell);
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.45, .55, 1.8), new THREE.MeshPhysicalMaterial({ color: 0x172b3b, metalness: .4, roughness: .12 }));
    cabin.position.set(0, 1.18, -.12);
    group.add(cabin);
    world.add(group);
    traffic.push({ group, t: (i + .15) / 10, speed: .018 + Math.random() * .012, offset: i % 2 ? 4.2 : -4.2 });
  }
}

function buildNeonCity() {
  addArch(40, 0xff2c91, 0x18eaff);
  addArch(155, 0xffdd3e, 0xff3d80);
  addArch(278, 0xff2c91, 0x18eaff);
  for (let z = 25; z < 390; z += 45) {
    const height = 28 + Math.random() * 76;
    addBuilding(-29 - Math.random() * 8, z, 22, 27, height, Math.random() > .5 ? 0xff36a8 : 0x25dfff);
    addBuilding(29 + Math.random() * 8, z + 18, 22, 27, height * (.7 + Math.random() * .5), Math.random() > .5 ? 0xffc72b : 0x33dfff);
  }
}

function buildCanyon(level) {
  const frost = level === 'frost';
  const palette = frost ? [0xd9e9ef,0xb7d3e2,0xeff8fb,0x9cb8d0] : [0x745274,0xc07677,0xe7a46f,0x575276];
  for (let i = 0; i < 12; i++) {
    addCloud((Math.random() - .5) * 260, 72 + Math.random() * 55, 60 + Math.random() * 390,
      frost ? 0xf3fbff : [0xffc19b,0xf5a7a4,0xd9909c][i % 3], .8 + Math.random() * .9);
  }
  for (let z = -60; z < 480; z += 23) {
    for (const side of [-1, 1]) {
      const x = side * (31 + Math.random() * 38);
      const h = 16 + Math.random() * 46;
      addLowPolyRidge(x, z + Math.random() * 14, 14 + Math.random() * 18, h, palette[Math.floor(Math.random() * palette.length)]);
      if (Math.random() > .3) {
        const bushColor = frost ? 0xe8f7ff : 0x4ab4a5;
        addCactus(x + side * (8 + Math.random() * 10), z + 4, frost ? .62 : .8, bushColor);
      }
    }
  }
  for (const z of [88, 225, 355]) {
    const gate = new THREE.Mesh(
      new THREE.TorusGeometry(18, .8, 8, 48, Math.PI),
      new THREE.MeshStandardMaterial({ color: frost ? 0xf3fbff : 0xe3aa87, roughness: .62, flatShading: true })
    );
    gate.position.set(0, 1.4, z);
    world.add(gate);
  }
}

function buildDesert() {
  const colors = [0xc9774b,0xe6a45e,0x96708e,0x735e89,0xb88565];
  for (let z = -70; z < 470; z += 24) {
    for (const side of [-1, 1]) {
      const x = side * (28 + Math.random() * 48);
      addLowPolyRidge(x, z + Math.random() * 18, 12 + Math.random() * 20, 12 + Math.random() * 28, colors[Math.floor(Math.random() * colors.length)]);
      if (Math.random() > .45) addCactus(x + side * 9, z, .65 + Math.random() * .45, 0x318e83);
    }
  }
  for (let i = 0; i < 24; i++) {
    const x = (Math.random() - .5) * 58;
    const z = Math.random() * 420;
    const crystal = new THREE.Mesh(
      new THREE.OctahedronGeometry(.6 + Math.random() * 1.3),
      new THREE.MeshStandardMaterial({ color: Math.random() > .5 ? 0x35e7da : 0xed73e6, emissive: 0x113c55, flatShading: true })
    );
    crystal.position.set(x, .8, z);
    crystal.rotation.set(Math.random(), Math.random(), Math.random());
    world.add(crystal);
  }
}

function setLevel(id) {
  if (!trackSpecs[id]) return;
  disposeWorld();
  currentLevel = id;
  const spec = trackSpecs[id];
  scene.background.setHex(spec.sky);
  scene.fog.color.setHex(spec.fog);
  scene.fog.density = spec.fogDensity;
  sky.material.uniforms.top.value.setHex(spec.sky);
  sky.material.uniforms.bottom.value.setHex(spec.horizon);
  hemi.color.setHex(spec.hemi);
  hemi.groundColor.setHex(spec.ground);
  moonLight.color.setHex(spec.sun);
  moonLight.intensity = id === 'neon' ? 1.1 : 2.8;
  moonLight.position.set(-80, 120, -40);
  addGround(spec.ground);
  addTrack();
  if (id === 'neon') {
    buildNeonCity();
    makeTraffic();
  } else if (id === 'sunset' || id === 'frost') {
    buildCanyon(id);
  } else {
    buildDesert();
  }
  rain.visible = id === 'neon' && weatherEnabled;
  document.querySelectorAll('.level-option').forEach(button => button.classList.toggle('active', button.dataset.level === id));
  document.querySelector('#raceName').textContent = spec.name;
  resetCar();
}

document.querySelectorAll('.level-option').forEach(button => {
  button.addEventListener('click', () => {
    raceActive = false;
    document.querySelector('#racePanel').classList.remove('show');
    setLevel(button.dataset.level);
  });
});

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
  const model = new THREE.Group();
  model.rotation.y = -Math.PI / 2;
  car.add(model);
  const data = carData[index];
  const paint = new THREE.MeshPhysicalMaterial({
    color: data.color, metalness: 0.54, roughness: 0.2,
    emissive: data.color, emissiveIntensity: .12,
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
  model.add(body);

  const cabin = extrudedProfile([
    [-1.12, 1.08], [-0.72, 1.62], [0.55, 1.65], [1.18, 1.1]
  ], 1.58, true, glass);
  cabin.castShadow = true;
  model.add(cabin);

  const splitter = new THREE.Mesh(new THREE.BoxGeometry(.22, .12, 2.05), carbon);
  splitter.position.set(-2.18, .42, 0);
  model.add(splitter);
  const diffuser = splitter.clone();
  diffuser.position.set(2.15, .42, 0);
  model.add(diffuser);

  const livery = new THREE.MeshBasicMaterial({ color: [0xdfff45, 0xff8b35, 0x54f0ff, 0xff3da9, 0xb7ff75, 0x65eaff][index] });
  for (const stripeZ of [-.32, .32]) {
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.35, .028, .2), livery);
    stripe.position.set(-1.48, 1.13, stripeZ);
    model.add(stripe);
  }
  for (const side of [-1, 1]) {
    const sill = new THREE.Mesh(new THREE.BoxGeometry(2.25, .12, .09), carbon);
    sill.position.set(.04, .5, side * .99);
    model.add(sill);
    const sideFlash = new THREE.Mesh(new THREE.BoxGeometry(1.35, .16, .025), livery);
    sideFlash.position.set(.12, .78, side * 1.01);
    model.add(sideFlash);
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(.35, .12, .22), carbon);
    mirror.position.set(-.7, 1.22, side * 1.02);
    model.add(mirror);
    const glow = new THREE.Mesh(
      new THREE.BoxGeometry(2.6, .035, .045),
      new THREE.MeshBasicMaterial({ color: livery.color, transparent: true, opacity: .8 })
    );
    glow.position.set(0, .28, side * .8);
    model.add(glow);
  }

  const headLight = new THREE.MeshBasicMaterial({ color: 0xcdeeff });
  const tailLight = new THREE.MeshBasicMaterial({ color: 0xff202f });
  for (const z of [-.72, .72]) {
    const head = new THREE.Mesh(new THREE.BoxGeometry(.08, .12, .58), headLight);
    head.position.set(-2.29, .78, z);
    model.add(head);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(.08, .14, .58), tailLight);
    tail.position.set(2.29, .78, z);
    model.add(tail);
  }

  for (const x of [-1.35, 1.35]) {
    for (const z of [-1.42, 1.42]) {
      const wheel = new THREE.Group();
      const tire = new THREE.Mesh(new THREE.CylinderGeometry(.48, .48, .34, 24), carbon);
      tire.rotation.x = Math.PI / 2;
      tire.castShadow = true;
      wheel.add(tire);
      const rim = new THREE.Mesh(
        new THREE.CylinderGeometry(.29, .29, .36, 10),
        new THREE.MeshStandardMaterial({ color: 0xbec5ca, roughness: .14, metalness: .95 })
      );
      rim.rotation.x = Math.PI / 2;
      wheel.add(rim);
      const brakeDisc = new THREE.Mesh(
        new THREE.CylinderGeometry(.22, .22, .37, 16),
        new THREE.MeshStandardMaterial({ color: 0x6d747a, metalness: .8, roughness: .35 })
      );
      brakeDisc.rotation.x = Math.PI / 2;
      wheel.add(brakeDisc);
      wheel.position.set(x, .48, z);
      model.add(wheel);
      wheels.push(wheel);
    }
  }

  const spoiler = new THREE.Mesh(new THREE.BoxGeometry(.12, .09, 1.9), carbon);
  spoiler.position.set(1.78, 1.38, 0);
  model.add(spoiler);
  for (const z of [-.68, .68]) {
    const support = new THREE.Mesh(new THREE.BoxGeometry(.12, .36, .12), carbon);
    support.position.set(1.55, 1.2, z);
    model.add(support);
  }
  car.traverse(o => { if (o.isMesh) o.receiveShadow = true; });
}
buildCar(activeCar);

// Rain and tire smoke
let weatherEnabled = true;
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
setLevel('neon');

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
  weatherEnabled = !weatherEnabled;
  rain.visible = currentLevel === 'neon' && weatherEnabled;
  document.querySelector('#weatherBtn').textContent = weatherEnabled ? 'ПОГОДА: ДОЖДЬ' : 'ПОГОДА: ЯСНО';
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
    wheel.rotation.z -= speed * dt * 2;
    if (i < 2) wheel.rotation.y = -steering * .34;
  });
  if (Math.abs(steering) > .48 && Math.abs(speed) > 20 && accelerate) spawnSmoke();

  traffic.forEach(t => {
    t.t = (t.t + t.speed * dt) % 1;
    const point = trackCurve.getPointAt(t.t);
    const tangent = trackCurve.getTangentAt(t.t).normalize();
    point.x += tangent.z * t.offset;
    point.z -= tangent.x * t.offset;
    t.group.position.copy(point);
    t.group.rotation.y = Math.atan2(tangent.x, tangent.z);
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
  const scale = .24;
  const mapPoint = point => ({ x: (point.x - pos.x) * scale, y: -(point.z - pos.z) * scale });
  mctx.beginPath();
  for (let i = 0; i <= 100; i++) {
    const point = mapPoint(trackCurve.getPointAt(i / 100));
    if (i === 0) mctx.moveTo(point.x, point.y);
    else mctx.lineTo(point.x, point.y);
  }
  mctx.closePath();
  mctx.lineWidth = 9;
  mctx.strokeStyle = 'rgba(120,145,157,.28)';
  mctx.stroke();
  mctx.lineWidth = 2;
  mctx.strokeStyle = currentLevel === 'neon' ? '#47e9ff' : currentLevel === 'frost' ? '#ecfbff' : '#ffdc9b';
  mctx.stroke();
  if (raceActive) {
    const cp = checkpoints[raceIndex];
    if (cp) {
      const point = mapPoint(cp);
      mctx.fillStyle = '#35c1ff';
      mctx.beginPath();
      mctx.arc(point.x, point.y, 5, 0, Math.PI * 2);
      mctx.fill();
    }
  }
  mctx.fillStyle = '#ffef80';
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
