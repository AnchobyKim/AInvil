import { digest, findingsReport, finite, identifier, index, integer, requireThat, rows } from "./production-qa-shared.mjs";

const dot = (a, b) => a.reduce((sum, value, i) => sum + value * b[i], 0);
const subtract = (a, b) => a.map((value, i) => value - b[i]);
const cross = ([a, b, c], [x, y, z]) => [b*z - c*y, c*x - a*z, a*y - b*x];
const norm = (v) => Math.hypot(...v);
const normalize = (v) => v.map((value) => value / norm(v));
const distance = (a, b) => norm(subtract(a, b));
const vector = (value, n, label) => rows(value, label, n, n).map((v) => finite(v, label, -1e6, 1e6));

function quaternion(value) {
  const q = vector(value, 4, "quaternion");
  requireThat(Math.abs(norm(q) - 1) <= 0.00001, "Quaternion must be unit length");
  return normalize(q);
}

function rotate(q, v) {
  const xyz = q.slice(0, 3), t = cross(xyz, v).map((x) => 2*x);
  return cross(xyz, t).map((x, i) => x + v[i] + q[3]*t[i]);
}

function polygonGeometry(points, tolerance) {
  const area = [0, 0, 0], center = [0, 0, 0], origin = points[0];
  for (let i = 1; i < points.length - 1; i += 1) {
    const sum = cross(subtract(points[i], origin), subtract(points[i + 1], origin));
    for (let axis = 0; axis < 3; axis += 1) area[axis] += sum[axis];
  }
  if (norm(area) <= tolerance * tolerance) return null;
  const normal = normalize(area);
  let total = 0;
  let valid = true;
  for (let i = 1; i < points.length - 1; i += 1) {
    const weight = dot(normal, cross(subtract(points[i], origin), subtract(points[i + 1], origin)));
    total += weight;
    valid &&= weight >= -tolerance * tolerance;
    for (let axis = 0; axis < 3; axis += 1) center[axis] += weight * (origin[axis] + points[i][axis] + points[i + 1][axis]) / 3;
  }
  return { normal, center: center.map((value) => value / total), valid };
}

export function verifyFaceAsset({ assetId, coordinateSpace, vertices, faces, distanceTolerance = 0.0001,
  angleTolerance = 0.5, previousFaces = [], settlements, requireSettlements = true, centerOfMass, symmetries = [],
  readConvention = "top" } = {}) {
  identifier(assetId, "asset ID");
  identifier(coordinateSpace, "coordinate space");
  finite(distanceTolerance, "distance tolerance", 0.00000001, 0.1);
  finite(angleTolerance, "angle tolerance in degrees", 0.001, 15);
  requireThat(["top", "support", "pose"].includes(readConvention), "Unknown face read convention");
  const angle = Math.cos(angleTolerance * Math.PI / 180), up = [0, 1, 0];
  const points = rows(vertices, "vertices", 4096, 4).map((v) => vector(v, 3, "vertex"));
  const definitions = index(rows(faces, "faces", 512, 4), "face");
  const previous = index(rows(previousFaces, "previous faces", 512), "previous face");
  const findings = [], geometry = new Map(), usedVertices = new Set(), edges = new Map();
  const fail = (code, details = {}) => findings.push({ severity: "fail", code, ...details });
  const missing = (code, details = {}) => findings.push({ severity: "missing", code, ...details });
  const massCenter = centerOfMass === undefined ? null : vector(centerOfMass, 3, "center of mass");
  const neighbors = new Map([...definitions.keys()].map((id) => [id, new Set()]));
  for (const [id, face] of definitions) {
    requireThat(typeof face.display === "string" && face.display.length > 0 && face.display.length <= 128, "Invalid face display");
    const loop = rows(face.vertices, "face vertices", 128, 3).map((i) => integer(i, "vertex index", 0, points.length - 1));
    requireThat(new Set(loop).size === loop.length, "Repeated vertex within face");
    loop.forEach((from, i) => {
      usedVertices.add(from);
      const to = loop[(i + 1) % loop.length], key = from < to ? `${from}:${to}` : `${to}:${from}`;
      if (!edges.has(key)) edges.set(key, []);
      edges.get(key).push({ id, from, to });
    });
    const polygon = loop.map((i) => points[i]), shape = polygonGeometry(polygon, distanceTolerance);
    if (!shape) {
      fail("DegenerateFace", { faceId: id });
      continue;
    }
    const plane = (v) => dot(shape.normal, subtract(v, shape.center));
    if (polygon.some((v) => Math.abs(plane(v)) > distanceTolerance)) fail("NonPlanarFace", { faceId: id });
    const inwardEdges = polygon.map((v, i) => cross(shape.normal, subtract(polygon[(i + 1) % polygon.length], v)));
    if (!shape.valid || inwardEdges.some((normal, i) => norm(normal) <= distanceTolerance
      || polygon.some((v) => dot(normalize(normal), subtract(v, polygon[i])) < -distanceTolerance))) {
      fail("NonConvexOrInvalidFacePolygon", { faceId: id });
    }
    if (points.some((v) => plane(v) > distanceTolerance)) fail("InwardOrNonConvexFace", { faceId: id });
    if (massCenter && plane(massCenter) >= -distanceTolerance) fail("CenterOfMassOutsideHull", { faceId: id });
    const expectedNormal = vector(face.normal, 3, "declared normal");
    if (Math.abs(norm(expectedNormal) - 1) > 0.00001 || dot(shape.normal, expectedNormal) < angle) fail("NormalMismatch", { faceId: id });
    if (distance(shape.center, vector(face.center, 3, "declared center")) > distanceTolerance) fail("CenterMismatch", { faceId: id });
    if (face.mark !== undefined) {
      const position = vector(face.mark.position, 3, "mark position"), direction = vector(face.mark.up, 3, "mark up");
      if (Math.abs(plane(position)) > distanceTolerance || inwardEdges.some((normal, i) =>
        dot(normalize(normal), subtract(position, polygon[i])) < -distanceTolerance)
        || Math.abs(norm(direction) - 1) > 0.00001 || Math.abs(dot(direction, shape.normal)) > Math.sqrt(1 - angle*angle)) {
        fail("InvalidFaceMark", { faceId: id });
      }
    }
    const readNormalWorld = face.readNormalWorld === undefined ? up : vector(face.readNormalWorld, 3, "world read normal");
    requireThat(Math.abs(norm(readNormalWorld) - 1) <= 0.00001, "World read normal must be unit length");
    requireThat(readConvention !== "top" || dot(readNormalWorld, up) >= 1 - 1e-10, "Top convention requires an upward read normal");
    geometry.set(id, { id, display: face.display, normal: shape.normal, center: shape.center,
      pose: quaternion(face.pose), readNormalWorld, supportFaceId: face.supportFaceId });
  }
  if (usedVertices.size !== points.length) fail("UnusedVertices");
  if (![...geometry.values()].some(({ normal, center }) =>
    points.some((vertex) => dot(normal, subtract(vertex, center)) < -distanceTolerance))) fail("ZeroVolumeHull");
  for (const [edge, sides] of edges) {
    if (sides.length !== 2 || sides[0].from !== sides[1].to) {
      fail("OpenOrInconsistentlyWoundEdge", { edge, faceIds: sides.slice(0, 8).map(({ id }) => id) });
      continue;
    }
    neighbors.get(sides[0].id).add(sides[1].id);
    neighbors.get(sides[1].id).add(sides[0].id);
  }
  const connected = new Set([faces[0].id]);
  for (const id of connected) for (const next of neighbors.get(id)) connected.add(next);
  if (connected.size !== faces.length) fail("DisconnectedMesh");
  for (const item of previous.values()) {
    const current = geometry.get(item.id);
    if (!current || current.display !== item.display
      || distance(current.center, vector(item.center, 3, "previous center")) > distanceTolerance
      || dot(current.normal, vector(item.normal, 3, "previous normal")) < angle) fail("FaceIdentityChanged", { faceId: item.id });
  }
  for (const face of geometry.values()) {
    const support = geometry.get(face.supportFaceId);
    if (!support || dot(rotate(face.pose, face.normal), face.readNormalWorld) < angle
      || dot(rotate(face.pose, support.normal), up) > -angle) {
      fail("InvalidFacePose", { faceId: face.id });
    }
  }
  if (readConvention === "support" && new Set([...geometry.values()].map(({ supportFaceId }) => supportFaceId)).size !== geometry.size) {
    fail("AmbiguousSupportMapping");
  }
  const checkedSymmetries = [];
  let matchingCost = 0;
  for (const symmetry of index(rows(symmetries, "declared symmetries", 96), "symmetry").values()) {
    const q = quaternion(symmetry.rotation), center = vector(symmetry.center ?? [0, 0, 0], 3, "symmetry center");
    const transform = (point) => rotate(q, subtract(point, center)).map((v, i) => v + center[i]);
    const pairs = index(rows(symmetry.pairs, "symmetry face mappings", faces.length, faces.length), "source face");
    requireThat(new Set([...pairs.values()].map(({ to }) => to)).size === faces.length, "Symmetry mapping must be bijective");
    const before = findings.length;
    for (const [id, { to }] of pairs) {
      const face = geometry.get(id), other = geometry.get(to);
      requireThat(definitions.has(id) && definitions.has(to), "Unknown symmetry face");
      if (!face || !other) continue;
      const from = definitions.get(id).vertices.map((i) => points[i]);
      const target = definitions.get(to).vertices.map((i) => points[i]);
      matchingCost += from.length * target.length;
      requireThat(matchingCost <= 2000000, "Symmetry matching budget exceeded");
      const remaining = [...target];
      for (const vertex of from) {
        const rotated = transform(vertex);
        const match = remaining.findIndex((v) => distance(rotated, v) <= distanceTolerance);
        if (match !== -1) remaining.splice(match, 1);
      }
      if (from.length !== target.length || remaining.length || distance(transform(face.center), other.center) > distanceTolerance
        || dot(rotate(q, face.normal), other.normal) < angle) fail("InvalidFaceSymmetry", { symmetryId: symmetry.id, faceId: id, to });
    }
    if (massCenter && distance(transform(massCenter), massCenter) > distanceTolerance) fail("MassCenterAsymmetry", { symmetryId: symmetry.id });
    if (findings.length === before) checkedSymmetries.push(symmetry.id);
  }
  const observed = new Set();
  for (const trial of index(rows(settlements ?? [], "settlements", 1024), "settlement").values()) {
    const face = geometry.get(trial.targetFaceId);
    requireThat(face, "Settlement target must identify a valid face");
    const samples = rows(trial.samples, "settlement samples", 1024, 2);
    const initial = quaternion(samples[0].rotation), initialTime = finite(samples[0].time, "settlement time", 0);
    let time = initialTime;
    let stable = true;
    for (const [i, sample] of samples.entries()) {
      const q = quaternion(sample.rotation), nextTime = finite(sample.time, "settlement time", 0);
      requireThat(i === 0 || nextTime > time, "Settlement times must increase");
      time = nextTime;
      const rotationTolerance = Math.cos(angleTolerance * Math.PI / 360);
      const matchingFaces = [...geometry.values()].filter((candidate) => {
        const support = geometry.get(candidate.supportFaceId);
        if (!support || dot(rotate(q, support.normal), up) > -angle) return false;
        if (readConvention === "support") return true;
        if (readConvention === "pose" && Math.abs(dot(candidate.pose, q)) < rotationTolerance) return false;
        return dot(rotate(q, candidate.normal), candidate.readNormalWorld) >= angle;
      });
      const changed = Math.abs(dot(initial, q)) < rotationTolerance;
      if (matchingFaces.length !== 1 || matchingFaces[0].id !== face.id
        || sample.reportedFaceId !== face.id || sample.display !== face.display || changed) {
        stable = false;
        fail("SettlementMismatch", { faceId: face.id, trialId: trial.id, sample: i });
        break;
      }
    }
    if (stable) observed.add(face.id);
  }
  if (requireSettlements) for (const id of geometry.keys()) if (!observed.has(id)) missing("MissingSettlement", { faceId: id });
  return findingsReport(findings, { manifest: {
    assetId, coordinateSpace, readConvention,
    meshDigest: digest({ vertices, faces: faces.map(({ id, vertices: loop }) => ({ id, loop })) }), faces: [...geometry.values()]
  }, checkedSymmetries, observedFaceIds: [...observed], limitation: "Convex planar face data and submitted post-settlement samples. Collider import and physics require separate execution." });
}
