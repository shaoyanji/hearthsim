use sim::defs::*;
use sim::path::*;
use sim::world::*;

fn day_ticks() -> u64 {
    1440 * TPM
}

fn count(evs: &[[i32; 4]], k: i32) -> usize {
    evs.iter().filter(|e| e[0] == k).count()
}

/// Run `ticks`, collecting all events.
fn run(w: &mut World, d: &Defs, ticks: u64) -> Vec<[i32; 4]> {
    let mut all = vec![];
    for _ in 0..ticks {
        w.tick(d);
        all.extend(std::mem::take(&mut w.events));
    }
    all
}

#[test]
fn defs_parse_and_have_twenty_objects() {
    let d = Defs::default_defs();
    assert_eq!(d.objects.len(), 20);
    assert_eq!(d.household.len(), 4);
    assert!(Defs::parse("{}").is_err());
}

#[test]
fn pathfinding_respects_walls_and_doors() {
    let d = Defs::default_defs();
    let w = World::new(1, &d);
    let g = w.grid();
    // living room (8,9) -> bedroom (16,10): must pass the door at vwall x=14,y=9.
    let p = astar(&g, (8, 9), &[(16, 10)]).expect("reachable");
    let mut cur = (8i32, 9i32);
    let mut through_door = false;
    for step in p.iter().rev() {
        let (dx, dy) = (step.0 as i32 - cur.0, step.1 as i32 - cur.1);
        assert!(g.step_ok(cur.0, cur.1, dx, dy), "illegal step {cur:?}->{step:?}");
        if cur.0 == 13 && step.0 == 14 {
            assert_eq!(cur.1, 9, "crossed the wall away from the door");
            through_door = true;
        }
        cur = (step.0 as i32, step.1 as i32);
    }
    assert!(through_door);
    // Window edge blocks movement, so a sealed room is unreachable.
    let mut w2 = World::new(1, &d);
    w2.vwall[(9 * 33 + 14) as usize] = EDGE_WALL;
    w2.vwall[(16 * 33 + 14) as usize] = EDGE_WALL;
    assert!(astar(&w2.grid(), (8, 9), &[(16, 10)]).is_none());
}

#[test]
fn three_days_of_autonomy_keep_everyone_alive() {
    let d = Defs::default_defs();
    let mut w = World::new(7, &d);
    let evs = run(&mut w, &d, day_ticks() * 3);
    assert_eq!(count(&evs, EV_STUCK), 0, "no teleport recoveries expected in the starter house");
    assert_eq!(count(&evs, EV_PASSOUT), 0, "nobody should collapse");
    assert!(count(&evs, EV_ACCIDENT) <= 1, "accidents: {}", count(&evs, EV_ACCIDENT));
    assert!(count(&evs, EV_DONE) > 60, "sims should act: {}", count(&evs, EV_DONE));
    assert!(count(&evs, EV_LEAVE) >= 3 * 3 / 2, "workers leave on workdays");
    assert!(count(&evs, EV_PAY) >= 3, "paychecks arrive");
    assert!(count(&evs, EV_SOCIAL) > 0, "sims talk to each other");
    for s in &w.sims {
        let avg: i32 = s.needs.iter().sum::<i32>() / 8;
        assert!(avg > 25_000, "{} average need {}", s.name, avg);
    }
    assert!(w.rel.iter().any(|r| r[0] != 0), "relationships change");
}

#[test]
fn idle_sims_never_stand_frozen() {
    let d = Defs::default_defs();
    let mut w = World::new(3, &d);
    run(&mut w, &d, 200);
    let mut idle_run = vec![0u32; w.sims.len()];
    let mut worst = 0;
    for _ in 0..3000 {
        w.tick(&d);
        for (i, s) in w.sims.iter().enumerate() {
            if s.cur.is_none() && s.away.is_none() {
                idle_run[i] += 1;
                worst = worst.max(idle_run[i]);
            } else {
                idle_run[i] = 0;
            }
        }
    }
    assert!(worst < 60, "worst idle streak {worst} ticks");
}

#[test]
fn replay_from_seed_and_commands_matches() {
    let d = Defs::default_defs();
    let mut a = World::new(99, &d);
    for t in 0..6000u64 {
        if t == 50 {
            a.push_cmd(Cmd::Queue { sim: 0, obj: 1, inter: 0 });
        }
        if t == 400 {
            a.push_cmd(Cmd::Place { def: 5, x: 3, y: 25, rot: 0 });
            a.push_cmd(Cmd::SetFloor { x: 12, y: 25, floor: 2 });
        }
        if t == 900 {
            a.push_cmd(Cmd::Social { sim: 1, target: 2, kind: 0 });
        }
        a.tick(&d);
        a.events.clear();
    }
    let mut b = World::new(99, &d);
    let log = a.cmd_log.clone();
    let mut it = log.iter().peekable();
    for _ in 0..6000u64 {
        while let Some((t, c)) = it.peek() {
            if *t == b.tick + 1 {
                b.push_cmd(*c);
                it.next();
            } else {
                break;
            }
        }
        b.tick(&d);
        b.events.clear();
    }
    assert_eq!(serde_json::to_string(&a).unwrap(), serde_json::to_string(&b).unwrap());
}

#[test]
fn save_and_load_continue_identically() {
    let d = Defs::default_defs();
    let mut a = World::new(5, &d);
    run(&mut a, &d, 4000);
    let json = serde_json::to_string(&a).unwrap();
    let mut b: World = serde_json::from_str(&json).unwrap();
    b.relink(&d);
    run(&mut a, &d, 3000);
    run(&mut b, &d, 3000);
    assert_eq!(serde_json::to_string(&a).unwrap(), serde_json::to_string(&b).unwrap());
    eprintln!("save size: {} bytes", json.len());
}

#[test]
fn player_queue_overrides_autonomy_and_cancel_works() {
    let d = Defs::default_defs();
    let mut w = World::new(11, &d);
    w.sims[0].needs[HUNGER] = 10_000;
    let fridge = w.objects.iter().find(|o| o.def == "fridge").unwrap().id;
    w.push_cmd(Cmd::Queue { sim: 0, obj: fridge, inter: 0 });
    let evs = run(&mut w, &d, 400);
    assert!(evs.iter().any(|e| e[0] == EV_DONE && e[1] == 0 && d.objects[e[2] as usize].id == "fridge"));
    assert!(w.sims[0].needs[HUNGER] > 20_000);
    // Queue three things then cancel the middle one and the current one.
    let tv = w.objects.iter().find(|o| o.def == "tv").unwrap().id;
    w.autonomy = false;
    for _ in 0..3 {
        w.push_cmd(Cmd::Queue { sim: 3, obj: tv, inter: 0 });
    }
    run(&mut w, &d, 2);
    assert_eq!(w.sims[3].queue.len(), 2, "one started, two still queued");
    w.push_cmd(Cmd::CancelAt { sim: 3, idx: 0 });
    run(&mut w, &d, 1);
    assert_eq!(w.sims[3].queue.len(), 1);
    w.push_cmd(Cmd::ClearQueue { sim: 3 });
    w.push_cmd(Cmd::CancelCur { sim: 3 });
    run(&mut w, &d, 2);
    assert!(w.sims[3].cur.is_none() && w.sims[3].queue.is_empty());
    let tvo = w.objects.iter().find(|o| o.id == tv).unwrap();
    assert!(tvo.user != Some(3), "object released after cancel");
}

#[test]
fn build_buy_sell_and_wall_commands() {
    let d = Defs::default_defs();
    let mut w = World::new(2, &d);
    let f0 = w.funds;
    let toilet = d.obj_idx("toilet").unwrap() as u16;
    let n0 = w.objects.len();
    w.push_cmd(Cmd::Place { def: toilet, x: 3, y: 25, rot: 0 });
    run(&mut w, &d, 1);
    assert_eq!(w.objects.len(), n0 + 1);
    assert_eq!(w.funds, f0 - 300);
    // Overlap is rejected and costs nothing.
    w.push_cmd(Cmd::Place { def: toilet, x: 3, y: 25, rot: 0 });
    run(&mut w, &d, 1);
    assert_eq!(w.objects.len(), n0 + 1);
    // Sell refunds half.
    let id = w.objects.last().unwrap().id;
    w.push_cmd(Cmd::Sell { obj: id });
    run(&mut w, &d, 1);
    assert_eq!(w.objects.len(), n0);
    assert_eq!(w.funds, f0 - 150);
    // Wall + door + window + floor charge the catalog prices.
    let f1 = w.funds;
    w.push_cmd(Cmd::SetEdge { x: 2, y: 2, horiz: true, val: 1 });
    w.push_cmd(Cmd::SetEdge { x: 3, y: 2, horiz: true, val: 2 });
    w.push_cmd(Cmd::SetEdge { x: 4, y: 2, horiz: true, val: 3 });
    w.push_cmd(Cmd::SetFloor { x: 2, y: 3, floor: 3 });
    run(&mut w, &d, 1);
    assert_eq!(w.funds, f1 - 12 - 60 - 45 - 5);
    // Can't afford: nothing happens.
    w.funds = 5;
    w.push_cmd(Cmd::Place { def: d.obj_idx("tv").unwrap() as u16, x: 3, y: 26, rot: 0 });
    run(&mut w, &d, 1);
    assert_eq!(w.objects.len(), n0);
}

#[test]
fn stuck_sim_recovers_by_teleport_and_logs() {
    let d = Defs::default_defs();
    let mut w = World::new(4, &d);
    w.autonomy = false;
    let toilet = w.objects.iter().find(|o| o.def == "toilet").unwrap().id;
    let (tx, ty) = (w.sims[0].tx as usize, w.sims[0].ty as usize);
    // One-tile pocket: unreachable at queue time, so the command is rejected instead of hanging.
    w.hwall[ty * 32 + tx] = EDGE_WALL;
    w.hwall[(ty + 1) * 32 + tx] = EDGE_WALL;
    w.vwall[ty * 33 + tx] = EDGE_WALL;
    w.vwall[ty * 33 + tx + 1] = EDGE_WALL;
    w.push_cmd(Cmd::Queue { sim: 0, obj: toilet, inter: 0 });
    let evs = run(&mut w, &d, 20);
    assert!(evs.iter().any(|e| e[0] == EV_REJECT && e[2] == REJ_UNREACHABLE));
    // Open it up, queue (path found), then seal a 3x3 ring around the sim before it can leave.
    w.hwall[ty * 32 + tx] = EDGE_NONE;
    w.hwall[(ty + 1) * 32 + tx] = EDGE_NONE;
    w.vwall[ty * 33 + tx] = EDGE_NONE;
    w.vwall[ty * 33 + tx + 1] = EDGE_NONE;
    w.push_cmd(Cmd::Queue { sim: 0, obj: toilet, inter: 0 });
    run(&mut w, &d, 1);
    assert!(w.sims[0].cur.is_some());
    for k in 0..3 {
        w.hwall[(ty - 1) * 32 + tx - 1 + k] = EDGE_WALL;
        w.hwall[(ty + 2) * 32 + tx - 1 + k] = EDGE_WALL;
        w.vwall[(ty - 1 + k) * 33 + tx - 1] = EDGE_WALL;
        w.vwall[(ty - 1 + k) * 33 + tx + 2] = EDGE_WALL;
    }
    let evs = run(&mut w, &d, 120);
    assert!(count(&evs, EV_STUCK) >= 1, "stuck recovery should log");
    assert!(w.log.iter().any(|l| l.kind == EV_STUCK));
    // Teleport lands next to the toilet and the sim finishes its action.
    assert!(evs.iter().any(|e| e[0] == EV_DONE && e[1] == 0));
}

#[test]
fn workday_cycle_pays_and_promotes_eventually() {
    let d = Defs::default_defs();
    let mut w = World::new(8, &d);
    let evs = run(&mut w, &d, day_ticks());
    assert!(evs.iter().any(|e| e[0] == EV_LEAVE && e[1] == 1), "Ben leaves for work");
    assert!(evs.iter().any(|e| e[0] == EV_PAY && e[1] == 1 && e[2] > 0 && e[3] == 0));
    assert!(w.sims[3].job.is_none());
    // Two work weeks.
    let evs = run(&mut w, &d, day_ticks() * 13);
    assert!(count(&evs, EV_BILL) >= 1);
    assert!(w.day() == 14);
}

#[test]
fn skills_level_and_unlock() {
    let d = Defs::default_defs();
    assert_eq!(level_of(0).0, 0);
    assert_eq!(level_of(30_000).0, 1);
    assert_eq!(level_of(75_000).0, 2);
    assert_eq!(level_of(10_000_000).0, 10);
    let mut w = World::new(1, &d);
    let stove = w.objects.iter().find(|o| o.def == "stove").unwrap().id;
    w.push_cmd(Cmd::Queue { sim: 0, obj: stove, inter: 1 });
    let evs = run(&mut w, &d, 2);
    assert!(evs.iter().any(|e| e[0] == EV_REJECT && e[2] == REJ_SKILL), "gourmet needs cooking 3");
}

#[test]
fn tick_cost_budget() {
    let d = Defs::default_defs();
    let mut w = World::new(7, &d);
    run(&mut w, &d, 2000);
    let t = std::time::Instant::now();
    let n = 20_000;
    let mut worst = std::time::Duration::ZERO;
    for _ in 0..n {
        let t0 = std::time::Instant::now();
        w.tick(&d);
        w.events.clear();
        worst = worst.max(t0.elapsed());
    }
    let avg = t.elapsed() / n;
    eprintln!("tick avg {avg:?}, worst {worst:?} (debug build)");
    assert!(avg.as_micros() < 2000);
}
