const GRID_EXTENT = 1.35;
const GRID_STEP = .15;
const GRID_LINE_WIDTH = .012;
const GRID_Z = -.205;

function addQuad(positions, normals, x1, y1, x2, y2) {
  const vertices = [[x1, y1, GRID_Z], [x2, y1, GRID_Z], [x2, y2, GRID_Z], [x1, y2, GRID_Z]];
  positions.push(...vertices[0], ...vertices[1], ...vertices[2], ...vertices[0], ...vertices[2], ...vertices[3]);
  for (let index = 0; index < 6; index += 1) normals.push(0, -1, 0);
}

export function buildGroundGrid() {
  const positions = [];
  const normals = [];
  for (let value = -GRID_EXTENT; value <= GRID_EXTENT + GRID_STEP / 2; value += GRID_STEP) {
    addQuad(positions, normals, value - GRID_LINE_WIDTH / 2, -GRID_EXTENT, value + GRID_LINE_WIDTH / 2, GRID_EXTENT);
    addQuad(positions, normals, -GRID_EXTENT, value - GRID_LINE_WIDTH / 2, GRID_EXTENT, value + GRID_LINE_WIDTH / 2);
  }
  return { positions, normals, triangles: positions.length / 9 };
}
