const GRID_EXTENT = 1.35;
const GRID_STEP = .15;
const GRID_LINE_WIDTH = .009;
const GRID_MAJOR_WIDTH = .016;
const GRID_AXIS_WIDTH = .028;
const GRID_Z = -.205;

function addQuad(positions, normals, x1, y1, x2, y2) {
  const vertices = [[x1, y1, GRID_Z], [x2, y1, GRID_Z], [x2, y2, GRID_Z], [x1, y2, GRID_Z]];
  positions.push(...vertices[0], ...vertices[1], ...vertices[2], ...vertices[0], ...vertices[2], ...vertices[3]);
  for (let index = 0; index < 6; index += 1) normals.push(0, -1, 0);
}

export function buildGroundGrid() {
  const positions = [];
  const normals = [];
  const count = Math.round((GRID_EXTENT * 2) / GRID_STEP);
  for (let index = 0; index <= count; index += 1) {
    const value = -GRID_EXTENT + index * GRID_STEP;
    const isAxis = Math.abs(value) < GRID_STEP / 3;
    const isMajor = index % 5 === 0;
    const width = isAxis ? GRID_AXIS_WIDTH : isMajor ? GRID_MAJOR_WIDTH : GRID_LINE_WIDTH;
    addQuad(positions, normals, value - width / 2, -GRID_EXTENT, value + width / 2, GRID_EXTENT);
    addQuad(positions, normals, -GRID_EXTENT, value - width / 2, GRID_EXTENT, value + width / 2);
  }
  return { positions, normals, triangles: positions.length / 9 };
}
