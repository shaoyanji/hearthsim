//! Grid A* with 8-way movement, wall/door/window edges and multi-goal targets.
use std::cmp::Reverse;
use std::collections::BinaryHeap;

pub const N: i32 = 32;
pub const EDGE_NONE: u8 = 0;
pub const EDGE_WALL: u8 = 1;
pub const EDGE_DOOR: u8 = 2;
pub const EDGE_WINDOW: u8 = 3;

pub struct Grid<'a> {
    /// hwall[y*32+x]: edge on the north side of tile (x,y); y in 0..=32.
    pub hwall: &'a [u8],
    /// vwall[y*33+x]: edge on the west side of tile (x,y); x in 0..=32.
    pub vwall: &'a [u8],
    /// Object index occupying each tile, or -1.
    pub occ: &'a [i16],
}

#[inline]
pub fn inb(x: i32, y: i32) -> bool {
    x >= 0 && y >= 0 && x < N && y < N
}

impl<'a> Grid<'a> {
    pub fn free(&self, x: i32, y: i32) -> bool {
        inb(x, y) && self.occ[(y * N + x) as usize] < 0
    }
    /// Is the shared edge between tile (x,y) and its orthogonal neighbour passable?
    pub fn edge_ok(&self, x: i32, y: i32, dx: i32, dy: i32) -> bool {
        let e = match (dx, dy) {
            (1, 0) => self.vwall[(y * (N + 1) + x + 1) as usize],
            (-1, 0) => self.vwall[(y * (N + 1) + x) as usize],
            (0, 1) => self.hwall[((y + 1) * N + x) as usize],
            (0, -1) => self.hwall[(y * N + x) as usize],
            _ => return false,
        };
        e == EDGE_NONE || e == EDGE_DOOR
    }
    /// Can a sim step from (x,y) by (dx,dy)? Diagonals need both orthogonal legs open.
    pub fn step_ok(&self, x: i32, y: i32, dx: i32, dy: i32) -> bool {
        let (nx, ny) = (x + dx, y + dy);
        if !self.free(nx, ny) {
            return false;
        }
        if dx != 0 && dy != 0 {
            self.free(x + dx, y)
                && self.free(x, y + dy)
                && self.edge_ok(x, y, dx, 0)
                && self.edge_ok(x, y, 0, dy)
                && self.edge_ok(x + dx, y, 0, dy)
                && self.edge_ok(x, y + dy, dx, 0)
        } else {
            self.edge_ok(x, y, dx, dy)
        }
    }
}

pub const DIRS: [(i32, i32); 8] = [(0, 1), (-1, 1), (-1, 0), (-1, -1), (0, -1), (1, -1), (1, 0), (1, 1)];

fn h(x: i32, y: i32, goals: &[(i32, i32)]) -> i32 {
    goals
        .iter()
        .map(|g| {
            let (dx, dy) = ((g.0 - x).abs(), (g.1 - y).abs());
            10 * (dx + dy) - 6 * dx.min(dy)
        })
        .min()
        .unwrap_or(0)
}

/// Returns the path in reverse order (last element = first step). Empty vec = already at goal.
pub fn astar(g: &Grid, start: (i32, i32), goals: &[(i32, i32)]) -> Option<Vec<(u8, u8)>> {
    if goals.is_empty() {
        return None;
    }
    let mut is_goal = [false; (N * N) as usize];
    for &(x, y) in goals {
        if inb(x, y) {
            is_goal[(y * N + x) as usize] = true;
        }
    }
    let si = (start.1 * N + start.0) as usize;
    if is_goal[si] {
        return Some(Vec::new());
    }
    let mut gs = [i32::MAX; (N * N) as usize];
    let mut from = [u16::MAX; (N * N) as usize];
    let mut open = BinaryHeap::new();
    gs[si] = 0;
    open.push(Reverse((h(start.0, start.1, goals), 0i32, si as u16)));
    while let Some(Reverse((_, gc, idx))) = open.pop() {
        let (x, y) = (idx as i32 % N, idx as i32 / N);
        if gc > gs[idx as usize] {
            continue;
        }
        if is_goal[idx as usize] {
            let mut path = Vec::new();
            let mut c = idx;
            while c as usize != si {
                path.push(((c as i32 % N) as u8, (c as i32 / N) as u8));
                c = from[c as usize];
            }
            return Some(path);
        }
        for (dx, dy) in DIRS {
            if !g.step_ok(x, y, dx, dy) {
                continue;
            }
            let (nx, ny) = (x + dx, y + dy);
            let ni = (ny * N + nx) as usize;
            let ng = gc + if dx != 0 && dy != 0 { 14 } else { 10 };
            if ng < gs[ni] {
                gs[ni] = ng;
                from[ni] = idx;
                open.push(Reverse((ng + h(nx, ny, goals), ng, ni as u16)));
            }
        }
    }
    None
}
