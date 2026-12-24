/*
 * Evolution Arena: a small rigid-body engine for animals that are learning to walk.
 *
 * Plain C, no libraries, compiled straight to WebAssembly (see build.sh).
 *
 * An animal is a tree of limbs. Each limb is the convex hull of two spheres (a "round cone"),
 * so the lowest point of a limb over flat ground is always on one of its two end spheres and
 * ground contact is exact. Limbs meet at joints. A joint is held together by a full 3x3 solve
 * and moved by a muscle: a damped spring that pulls towards the angle the nerves ask for, and
 * that can never pull harder than real muscle of that thickness.
 *
 * The solver is extended position-based dynamics with small substeps (Mueller, Macklin,
 * Chentanez, Jeschke, Kim: "Detailed Rigid Body Simulation with Extended Position Based
 * Dynamics", 2020). Everything runs in double precision with our own sine, so a given genome
 * takes exactly the same steps on every computer.
 */

typedef double f;
typedef struct { f x, y, z; } V;
typedef struct { f x, y, z, w; } Q;

#define EXPORT __attribute__((visibility("default")))
#define INL static inline __attribute__((always_inline))

#define MAXB 24            /* limbs per animal */
#define MAXP 48            /* limb pairs that may be touching at once */
#define NWORLDS 128
#define SPEC 32            /* numbers per limb in the build description */

#define FPS 60
#define PI 3.14159265358979323846
#define TAU 6.28318530717958647692

/* ------------------------------------------------------------------ small maths */

INL f absf(f a) { return __builtin_fabs(a); }
INL f root(f a) { return __builtin_sqrt(a); }
INL f minf(f a, f b) { return a < b ? a : b; }
INL f maxf(f a, f b) { return a > b ? a : b; }
INL f clampf(f a, f lo, f hi) { return a < lo ? lo : a > hi ? hi : a; }

INL V v3(f x, f y, f z) { V r = { x, y, z }; return r; }
INL V add(V a, V b) { return v3(a.x + b.x, a.y + b.y, a.z + b.z); }
INL V sub(V a, V b) { return v3(a.x - b.x, a.y - b.y, a.z - b.z); }
INL V mul(V a, f s) { return v3(a.x * s, a.y * s, a.z * s); }
INL V mad(V a, V b, f s) { return v3(a.x + b.x * s, a.y + b.y * s, a.z + b.z * s); }
INL f dot(V a, V b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
INL V cross(V a, V b) {
  return v3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
}
INL f len(V a) { return root(dot(a, a)); }

INL Q qmul(Q a, Q b) {
  Q r;
  r.x = a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y;
  r.y = a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x;
  r.z = a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w;
  r.w = a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z;
  return r;
}
INL Q conj(Q a) { Q r = { -a.x, -a.y, -a.z, a.w }; return r; }
INL V rot(Q q, V v) {
  V u = v3(q.x, q.y, q.z);
  V t = mul(cross(u, v), 2.0);
  return add(mad(v, t, q.w), cross(u, t));
}
/* q applied to +x: the direction a limb is pointing */
INL V axis(Q q) {
  return v3(1.0 - 2.0 * (q.y * q.y + q.z * q.z), 2.0 * (q.x * q.y + q.w * q.z), 2.0 * (q.x * q.z - q.w * q.y));
}

/* sine by range reduction and an odd polynomial */
static f sine(f a) {
  a -= __builtin_floor(a / TAU + 0.5) * TAU;
  if (a > PI * 0.5) a = PI - a;
  else if (a < -PI * 0.5) a = -PI - a;
  f s = a * a;
  return a * (1.0 + s * (-1.0 / 6.0 + s * (1.0 / 120.0 + s * (-1.0 / 5040.0 + s * (1.0 / 362880.0 +
         s * (-1.0 / 39916800.0 + s * (1.0 / 6227020800.0)))))));
}
static f cosine(f a) { return sine(a + PI * 0.5); }

INL Q expq(V r) {
  f a = len(r);
  Q q;
  if (a < 1e-9) { q.x = r.x * 0.5; q.y = r.y * 0.5; q.z = r.z * 0.5; q.w = 1.0; return q; }
  f s = sine(a * 0.5) / a;
  q.x = r.x * s; q.y = r.y * s; q.z = r.z * s; q.w = cosine(a * 0.5);
  return q;
}

/* symmetric 3x3 solve */
typedef struct { f xx, yy, zz, xy, xz, yz; } S;
INL V solve(S k, V d) {
  f a = k.yy * k.zz - k.yz * k.yz;
  f b = k.xz * k.yz - k.xy * k.zz;
  f c = k.xy * k.yz - k.xz * k.yy;
  f e = 1.0 / (k.xx * a + k.xy * b + k.xz * c);
  f g = k.xx * k.zz - k.xz * k.xz;
  f h = k.xy * k.xz - k.xx * k.yz;
  f i = k.xx * k.yy - k.xy * k.xy;
  return v3((a * d.x + b * d.y + c * d.z) * e, (b * d.x + g * d.y + h * d.z) * e, (c * d.x + h * d.y + i * d.z) * e);
}

/* ------------------------------------------------------------------ the world */

typedef struct {
  V x, v, w;            /* centre of mass, velocity, angular velocity */
  Q q;                  /* orientation: local +x runs along the limb */
  V xp; Q qp;           /* the same at the start of the substep */
  f mi, i1, i2;         /* inverse mass, inverse inertia along and across the limb */
  f ca, cb;             /* centre of mass to sphere A and to sphere B */
  f ra, rb;             /* sphere radii */
  f m;
  Q rest;               /* rest pose, for sensing tilt */
  int parent, touchA;
  f load, loadNow;      /* ground force on this limb, smoothed and in this frame (N) */
  f lnA, lnB; V rA, rB; /* contact bookkeeping within a substep */
} Body;

typedef struct {
  int p, c;             /* parent limb, child limb */
  V ap;                 /* joint position in the parent's frame */
  V s, l;               /* swing and lift axes in the parent's frame */
  Q rel;                /* child orientation relative to the parent at rest */
  f tmax, kp, kd;
  f ampS, phS, ampL, phL, harm, skew, side, steer, pitch, roll, touch;
  f clock;              /* this joint's own rhythm, in radians */
  f s0, l0, s1, l1;     /* commanded angles at the start and end of the frame */
} Joint;

typedef struct {
  int nb, nj, np;
  Body b[MAXB];
  Joint j[MAXB];
  unsigned char ex[MAXB][MAXB];      /* pairs that are allowed to overlap */
  int pa[MAXP], pb[MAXP];
  f g, mu, lane;                     /* gravity, grip, half the width of the lane */
  f bump, seed;                      /* height of the rubble, which rubble */
  int sub;
  f freq;
  int frame, settle, limit, nose;
  int status;                        /* 0 on the marks, 1 running, 2 finished, 3 left the lane, 4 gave up, 5 broken, 6 on its back */
  f start, score, best;
  f work, mass, peak;
  f comx, comy, comz;
  f upright;                         /* 1 as it was born, -1 upside down */
} World;

static World W[NWORLDS];
static f spec[MAXB * SPEC];

EXPORT f *spec_ptr(void) { return spec; }
EXPORT World *world(int i) { return &W[i]; }

/* ------------------------------------------------------------------ ground */

static f hash1(f n) { f s = sine(n * 127.1 + 311.7) * 43758.5453; return s - __builtin_floor(s); }
INL f smooth(f t) { t = clampf(t, 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }

/* Rubble. The course starts flat so nobody trips on the start line. */
static f ground(const World *w, f x, f z) {
  f in = smooth((absf(x) - 1.0) / 1.5);
  if (w->bump <= 0.0 || in <= 0.0) return 0.0;
  f cx = x / 0.42, cz = z / 0.42;
  f ix = __builtin_floor(cx), iz = __builtin_floor(cz);
  f fx = smooth(cx - ix), fz = smooth(cz - iz);
  f o = iz * 113.0 + w->seed;
  f a = hash1(ix * 7.0 + o), b = hash1(ix * 7.0 + 7.0 + o);
  f c = hash1(ix * 7.0 + 113.0 + o), d = hash1(ix * 7.0 + 120.0 + o);
  return w->bump * in * ((a * (1.0 - fx) + b * fx) * (1.0 - fz) + (c * (1.0 - fx) + d * fx) * fz);
}
EXPORT f ground_height(World *w, f x, f z) { return ground(w, x, z); }

INL f surface(const World *w, V c, V *n) {
  const f e = 0.01;
  f h = ground(w, c.x, c.z);
  f hx = (ground(w, c.x + e, c.z) - ground(w, c.x - e, c.z)) / (2.0 * e);
  f hz = (ground(w, c.x, c.z + e) - ground(w, c.x, c.z - e)) / (2.0 * e);
  f k = 1.0 / root(1.0 + hx * hx + hz * hz);
  *n = v3(-hx * k, k, -hz * k);
  return (c.y - h) * k;
}

/* ------------------------------------------------------------------ applying corrections */

INL V invI(const Body *b, V a, V t) { return mad(mul(t, b->i2), a, (b->i1 - b->i2) * dot(a, t)); }

INL void turn(Body *b, V r) {
  Q d = { r.x * 0.5, r.y * 0.5, r.z * 0.5, 0.0 };
  Q m = qmul(d, b->q);
  Q q = { b->q.x + m.x, b->q.y + m.y, b->q.z + m.z, b->q.w + m.w };
  f n = 1.5 - 0.5 * (q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w);
  if (n < 0.9) n = 1.0 / root(q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w);
  q.x *= n; q.y *= n; q.z *= n; q.w *= n;
  b->q = q;
}

/* how far a limb has turned since the substep began, as a rotation vector */
INL V turned(const Body *b) {
  Q d = qmul(b->q, conj(b->qp));
  f s = d.w < 0.0 ? -2.0 : 2.0;
  return v3(d.x * s, d.y * s, d.z * s);
}

/* ------------------------------------------------------------------ muscles */

#define OMEGA 14.0          /* joint speed (rad/s) at which muscle has no force left (Hill) */
#define LIGAMENT 1.0        /* beyond this error (rad) ligaments take over from muscle */

static void muscle(World *w, Joint *j, f t, f h) {
  Body *b1 = &w->b[j->p], *b2 = &w->b[j->c];
  f s = j->s0 + (j->s1 - j->s0) * t, l = j->l0 + (j->l1 - j->l0) * t;
  Q want = qmul(b1->q, qmul(expq(add(mul(j->s, s), mul(j->l, l))), j->rel));
  Q e = qmul(want, conj(b2->q));
  f sg = e.w < 0.0 ? -2.0 : 2.0;
  V phi = v3(e.x * sg, e.y * sg, e.z * sg);
  V del = sub(turned(b2), turned(b1));

  f hk = h * h * j->kp, hd = h * j->kd, c = 1.0 / (hk + hd);
  V rhs = mul(sub(mul(phi, hk), mul(del, hd)), c);

  V a1 = axis(b1->q), a2 = axis(b2->q);
  f be1 = b1->i1 - b1->i2, be2 = b2->i1 - b2->i2, d = b1->i2 + b2->i2 + c;
  S k;
  k.xx = d + be1 * a1.x * a1.x + be2 * a2.x * a2.x;
  k.yy = d + be1 * a1.y * a1.y + be2 * a2.y * a2.y;
  k.zz = d + be1 * a1.z * a1.z + be2 * a2.z * a2.z;
  k.xy = be1 * a1.x * a1.y + be2 * a2.x * a2.y;
  k.xz = be1 * a1.x * a1.z + be2 * a2.x * a2.z;
  k.yz = be1 * a1.y * a1.z + be2 * a2.y * a2.z;
  V p = solve(k, rhs);

  f n = len(p);
  if (n < 1e-30) return;
  /* Force and speed trade off in muscle: a fast-shortening muscle is a weak one. */
  f om = dot(del, p) / (n * h);
  f fv = om > 0.0 ? maxf(0.0, 1.0 - om / OMEGA) : minf(1.4, 1.0 - 0.5 * om / OMEGA);
  f lim = j->tmax * fv;
  f ang = len(phi);
  if (ang > LIGAMENT) lim += j->kp * 2.0 * (ang - LIGAMENT);
  lim *= h * h;
  if (n > lim) p = mul(p, lim / n);

  V t1 = invI(b1, a1, p), t2 = invI(b2, a2, p);
  turn(b2, t2);
  turn(b1, mul(t1, -1.0));
  f dw = dot(p, add(del, mul(add(t1, t2), 0.5))) / (h * h);
  if (dw > 0.0) w->work += dw;
}

/* ------------------------------------------------------------------ joints hold together */

static void hold(World *w, Joint *j) {
  Body *b1 = &w->b[j->p], *b2 = &w->b[j->c];
  V a1 = axis(b1->q), a2 = axis(b2->q);
  V r1 = rot(b1->q, j->ap), r2 = mul(a2, -b2->ca);
  V d = sub(add(b1->x, r1), add(b2->x, r2));
  V u = cross(r1, a1);
  f al1 = b1->i2, be1 = b1->i1 - b1->i2, al2 = b2->i2;
  f dg = b1->mi + b2->mi + al1 * dot(r1, r1) + al2 * dot(r2, r2);
  S k;
  k.xx = dg - al1 * r1.x * r1.x - al2 * r2.x * r2.x + be1 * u.x * u.x;
  k.yy = dg - al1 * r1.y * r1.y - al2 * r2.y * r2.y + be1 * u.y * u.y;
  k.zz = dg - al1 * r1.z * r1.z - al2 * r2.z * r2.z + be1 * u.z * u.z;
  k.xy = -al1 * r1.x * r1.y - al2 * r2.x * r2.y + be1 * u.x * u.y;
  k.xz = -al1 * r1.x * r1.z - al2 * r2.x * r2.z + be1 * u.x * u.z;
  k.yz = -al1 * r1.y * r1.z - al2 * r2.y * r2.z + be1 * u.y * u.z;
  V p = solve(k, d);
  b2->x = mad(b2->x, p, b2->mi);
  b1->x = mad(b1->x, p, -b1->mi);
  turn(b2, invI(b2, a2, cross(r2, p)));
  turn(b1, invI(b1, a1, cross(p, r1)));
}

/* ------------------------------------------------------------------ touching the ground */

INL f touch(World *w, Body *b, f s, f R, V *rOut, V *nOut) {
  V a = axis(b->q);
  V c = mad(b->x, a, s);
  V n = v3(0.0, 1.0, 0.0);
  f pen;
  if (w->bump <= 0.0) pen = R - c.y;
  else if (c.y - R > w->bump) return 0.0;
  else pen = R - surface(w, c, &n);
  if (pen <= 0.0) return 0.0;
  V r = mad(mul(a, s), n, -R);
  V rn = cross(r, n);
  f wn = b->mi + dot(rn, invI(b, a, rn));
  f ln = pen / wn;
  b->x = mad(b->x, n, ln * b->mi);
  turn(b, mul(invI(b, a, rn), ln));
  /* Friction: undo the sideways slip of this substep, but never by more than the cone allows. */
  V dp = add(sub(b->x, b->xp), cross(turned(b), r));
  dp = mad(dp, n, -dot(dp, n));
  f m = len(dp);
  if (m > 1e-12) {
    V t = mul(dp, 1.0 / m);
    V rt = cross(r, t);
    f wt = b->mi + dot(rt, invI(b, a, rt));
    f lt = -minf(m / wt, w->mu * ln);
    b->x = mad(b->x, t, lt * b->mi);
    turn(b, mul(invI(b, a, rt), lt));
  }
  *rOut = r; *nOut = n;
  return ln;
}

/* a contact may stop a foot, it may not throw it */
INL void no_bounce(Body *b, f ln, V r, V n) {
  if (ln <= 0.0) return;
  f vn = dot(n, add(b->v, cross(b->w, r)));
  if (vn <= 0.0) return;
  V a = axis(b->q);
  V rn = cross(r, n);
  f p = -vn / (b->mi + dot(rn, invI(b, a, rn)));
  b->v = mad(b->v, n, p * b->mi);
  b->w = add(b->w, mul(invI(b, a, rn), p));
}

/* ------------------------------------------------------------------ limbs touching limbs */

static f closest(V p1, V d1, V p2, V d2, f *sOut, f *tOut) {
  V r = sub(p1, p2);
  f a = dot(d1, d1), e = dot(d2, d2), g = dot(d2, r), c = dot(d1, r), b = dot(d1, d2);
  f den = a * e - b * b, s, t;
  s = den > 1e-9 ? clampf((b * g - c * e) / den, 0.0, 1.0) : 0.5;
  t = (b * s + g) / e;
  if (t < 0.0) { t = 0.0; s = clampf(-c / a, 0.0, 1.0); }
  else if (t > 1.0) { t = 1.0; s = clampf((b - c) / a, 0.0, 1.0); }
  *sOut = s; *tOut = t;
  return len(sub(mad(p1, d1, s), mad(p2, d2, t)));
}

INL void ends(const Body *b, V *p, V *d) {
  V a = axis(b->q);
  *p = mad(b->x, a, -b->ca);
  *d = mul(a, b->ca + b->cb);
}

static void part(World *w, int i, int k) {
  Body *b1 = &w->b[i], *b2 = &w->b[k];
  V p1, d1, p2, d2; f s, t;
  ends(b1, &p1, &d1); ends(b2, &p2, &d2);
  f d = closest(p1, d1, p2, d2, &s, &t);
  f r1 = b1->ra + (b1->rb - b1->ra) * s, r2 = b2->ra + (b2->rb - b2->ra) * t;
  f pen = r1 + r2 - d;
  if (pen <= 0.0 || d < 1e-9) return;
  V c1 = mad(p1, d1, s), c2 = mad(p2, d2, t);
  V n = mul(sub(c2, c1), 1.0 / d);
  V x1 = sub(mad(c1, n, r1), b1->x), x2 = sub(mad(c2, n, -r2), b2->x);
  V a1 = axis(b1->q), a2 = axis(b2->q);
  V n1 = cross(x1, n), n2 = cross(x2, n);
  V i1 = invI(b1, a1, n1), i2 = invI(b2, a2, n2);
  /* soft: flesh has give, and a stiff push here would be free energy */
  f ln = 0.35 * pen / (b1->mi + b2->mi + dot(n1, i1) + dot(n2, i2));
  b1->x = mad(b1->x, n, -ln * b1->mi);
  b2->x = mad(b2->x, n, ln * b2->mi);
  turn(b1, mul(i1, -ln));
  turn(b2, mul(i2, ln));
}

static void near_pairs(World *w) {
  w->np = 0;
  for (int i = 0; i < w->nb; i++) {
    Body *b1 = &w->b[i];
    f h1 = 0.5 * (b1->ca + b1->cb) + maxf(b1->ra, b1->rb);
    V m1 = mad(b1->x, axis(b1->q), 0.5 * (b1->cb - b1->ca));
    for (int k = i + 1; k < w->nb; k++) {
      if (w->ex[i][k]) continue;
      Body *b2 = &w->b[k];
      f reach = h1 + 0.5 * (b2->ca + b2->cb) + maxf(b2->ra, b2->rb) + 0.06;
      V g = sub(m1, mad(b2->x, axis(b2->q), 0.5 * (b2->cb - b2->ca)));
      if (dot(g, g) > reach * reach) continue;
      V p1, d1, p2, d2; f s, t;
      ends(b1, &p1, &d1); ends(b2, &p2, &d2);
      f d = closest(p1, d1, p2, d2, &s, &t);
      if (d < b1->ra + (b1->rb - b1->ra) * s + b2->ra + (b2->rb - b2->ra) * t + 0.06 && w->np < MAXP) {
        w->pa[w->np] = i; w->pb[w->np] = k; w->np++;
      }
    }
  }
}

/* ------------------------------------------------------------------ one substep */

static void substep(World *w, f t, f h) {
  f ih = 1.0 / h;
  V nA[MAXB], nB[MAXB];
  for (int i = 0; i < w->nb; i++) {
    Body *b = &w->b[i];
    b->xp = b->x; b->qp = b->q;
    b->v.y -= w->g * h;
    b->x = mad(b->x, b->v, h);
    /* gyroscopic term for a body that is round about its own axis */
    V a = axis(b->q);
    f k = (1.0 / b->i1 - 1.0 / b->i2) * b->i2 * dot(a, b->w) * h;
    b->w = mad(b->w, cross(b->w, a), -k);
    turn(b, mul(b->w, h));
  }
  for (int i = 0; i < w->nj; i++) muscle(w, &w->j[i], t, h);
  for (int i = w->nj - 1; i >= 0; i--) hold(w, &w->j[i]);
  for (int i = 0; i < w->np; i++) part(w, w->pa[i], w->pb[i]);
  for (int i = 0; i < w->nj; i++) hold(w, &w->j[i]);
  for (int i = 0; i < w->nb; i++) {
    Body *b = &w->b[i];
    b->lnB = touch(w, b, b->cb, b->rb, &b->rB, &nB[i]);
    b->lnA = b->touchA ? touch(w, b, -b->ca, b->ra, &b->rA, &nA[i]) : 0.0;
    b->loadNow += (b->lnA + b->lnB) * ih * ih;
  }
  for (int i = 0; i < w->nb; i++) {
    Body *b = &w->b[i];
    b->v = mul(sub(b->x, b->xp), ih);
    b->w = mul(turned(b), ih);
    no_bounce(b, b->lnB, b->rB, nB[i]);
    no_bounce(b, b->lnA, b->rA, nA[i]);
  }
}

/* ------------------------------------------------------------------ nerves */

/*
 * There is no brain here, only a spinal cord. Every joint has a rhythm of its own (how far,
 * when, how lopsided) and a few reflexes that lean on it: a compass that knows which way the
 * finish line is, a sense of balance, and the feeling of ground under the foot.
 */
static void nerves(World *w, f amp) {
  const f dt = 1.0 / FPS;
  Body *r = &w->b[0];
  Q d = qmul(r->q, conj(r->rest));
  V fw = rot(d, v3(1.0, 0.0, 0.0)), up = rot(d, v3(0.0, 1.0, 0.0));
  w->upright = up.y;
  f drift = w->lane > 0.0 ? clampf(w->comz / w->lane, -1.0, 1.0) : 0.0;
  f bias = clampf(fw.z * 1.2 + drift * 0.6, -1.0, 1.0);
  f weight = maxf(w->mass * w->g, 1e-6);
  for (int i = 0; i < w->nj; i++) {
    Joint *j = &w->j[i];
    f load = clampf(w->b[j->c].load / weight, 0.0, 1.0);
    if (amp > 0.0) j->clock += TAU * w->freq * j->harm * dt * (1.0 + j->touch * load);
    f a = j->clock + j->phS, b = j->clock + j->phL;
    f sa = sine(a + j->skew * sine(a)), sb = sine(b);
    f veer = j->side != 0.0 ? maxf(0.0, 1.0 + j->steer * j->side * bias) : 1.0;
    f lean = j->side == 0.0 ? j->steer * bias * 0.5 : 0.0;
    j->s0 = j->s1; j->l0 = j->l1;
    j->s1 = amp * (j->ampS * sa * veer + j->pitch * up.x);
    j->l1 = amp * (j->ampL * sb + j->roll * up.z * (j->side != 0.0 ? j->side : 1.0) + lean);
  }
}

/* ------------------------------------------------------------------ one frame */

/* the hindmost point of the animal, or with `front` the foremost */
static f edge(const World *w, int front) {
  f lo = 1e9, hi = -1e9;
  for (int i = 0; i < w->nb; i++) {
    const Body *b = &w->b[i];
    V a = axis(b->q);
    f x1 = b->x.x + a.x * b->cb, x2 = b->x.x - a.x * b->ca;
    lo = minf(lo, minf(x1 - b->rb, x2 - b->ra));
    hi = maxf(hi, maxf(x1 + b->rb, x2 + b->ra));
  }
  return front ? hi : lo;
}

static void centre(World *w) {
  V c = v3(0, 0, 0), v = v3(0, 0, 0);
  for (int i = 0; i < w->nb; i++) { c = mad(c, w->b[i].x, w->b[i].m); v = mad(v, w->b[i].v, w->b[i].m); }
  w->comx = c.x / w->mass; w->comy = c.y / w->mass; w->comz = c.z / w->mass;
  w->peak = maxf(w->peak, len(v) / w->mass);
}

EXPORT void step_frame(World *w) {
  f t = (f)(w->frame - w->settle) / FPS;           /* seconds since the gun */
  nerves(w, t < 0.0 ? 0.0 : smooth((t + 1.0 / FPS) / 0.35));
  near_pairs(w);
  for (int i = 0; i < w->nb; i++) w->b[i].loadNow = 0.0;
  f h = 1.0 / (FPS * w->sub);
  for (int s = 0; s < w->sub; s++) substep(w, (f)(s + 1) / w->sub, h);
  for (int i = 0; i < w->nb; i++) {
    Body *b = &w->b[i];
    b->loadNow /= w->sub;
    b->load += (b->loadNow - b->load) * 0.35;
  }
  /* what presses on the foot is felt all the way up the leg */
  for (int i = w->nb - 1; i > 0; i--) {
    int p = w->b[i].parent;
    if (p > 0) w->b[p].load = maxf(w->b[p].load, w->b[i].load);
  }
  centre(w);
  w->frame++;

  f mark = edge(w, w->nose);
  if (!(absf(mark) < 1e4) || w->peak > 60.0) { w->status = 5; w->score = 0.0; return; }
  if (w->frame <= w->settle) { w->start = mark; w->work = 0.0; w->peak = 0.0; return; }
  if (w->status == 0) w->status = 1;
  if (w->status == 1) {
    w->score = mark - w->start;
    w->best = maxf(w->best, w->score);
    int gone = w->frame - w->settle;
    if (w->lane > 0.0 && absf(w->comz) > w->lane) w->status = 3;
    else if (w->lane > 0.0 && w->upright < -0.3) w->status = 6;
    else if (gone == 3 * FPS && w->best < 0.08) w->status = 4;
    else if (gone >= w->limit) w->status = 2;
  }
}

/* run a whole race without coming back to JavaScript */
EXPORT f race(World *w) {
  while (w->status < 2) step_frame(w);
  return w->score;
}

/* ------------------------------------------------------------------ building an animal */

/* Mass, balance point and inertia of a round cone, by slicing it into discs. */
static void solid(f L, f ra, f rb, f rho, f *m, f *c, f *ia, f *it) {
  f sa = clampf((ra - rb) / maxf(L, 1e-6), -0.999, 0.999), ca = root(1.0 - sa * sa);
  f x0 = ra * sa, x1 = L + rb * sa, y0 = ra * ca, y1 = rb * ca;
  f lo = -ra, hi = L + rb;
  const int N = 40;
  f ds = (hi - lo) / N, M = 0, C = 0, I = 0, T = 0;
  for (int i = 0; i < N; i++) {
    f s = lo + (i + 0.5) * ds, r2;
    if (s < x0) r2 = ra * ra - s * s;
    else if (s > x1) r2 = rb * rb - (s - L) * (s - L);
    else { f y = y0 + (y1 - y0) * (s - x0) / maxf(x1 - x0, 1e-9); r2 = y * y; }
    r2 = maxf(r2, 0.0);
    f dm = rho * PI * r2 * ds;
    M += dm; C += dm * s; I += 0.5 * r2 * dm; T += (0.25 * r2 + s * s) * dm;
  }
  *m = M; *c = C / M; *ia = I; *it = T - C * C / M;
}

EXPORT f solid_volume(f L, f ra, f rb) { f m, c, a, t; solid(L, ra, rb, 1.0, &m, &c, &a, &t); return m; }

/* shortest turn that points +x along d */
static Q aim(V d) {
  Q q = { 0.0, -d.z, d.y, 1.0 + d.x };
  f n = root(q.y * q.y + q.z * q.z + q.w * q.w);
  if (n < 1e-6) { q.x = 0; q.y = 0; q.z = 1; q.w = 0; return q; }
  q.y /= n; q.z /= n; q.w /= n;
  return q;
}

EXPORT void reset(World *w, f gravity, f friction, f lane, f bump, f seed, int sub, f settle, f seconds, int nose) {
  w->nb = w->nj = w->np = 0;
  w->g = gravity; w->mu = friction; w->lane = lane;
  w->bump = bump; w->seed = seed;
  w->sub = sub; w->nose = nose;
  w->frame = 0; w->settle = (int)(settle * FPS); w->limit = (int)(seconds * FPS + 0.5);
  w->status = 0; w->start = 0; w->score = 0; w->best = 0; w->work = 0; w->peak = 0; w->mass = 0;
  w->comx = w->comy = w->comz = 0; w->upright = 1.0;
}

/*
 * Reads n limbs from the description JavaScript wrote at spec_ptr(). Per limb:
 *  0 parent (-1 for the first)  1-3 joint position  4-6 direction  7 length  8 9 radii
 *  10-12 swing axis  13-15 lift axis  16 side  17 swing size  18 swing phase  19 lift size
 *  20 lift phase  21 harmonic  22 lopsidedness  23 strength 0..1  24 steer  25 balance (pitch)
 *  26 balance (roll)  27 touch  28 radius of the muscle at the joint
 */
EXPORT int build(World *w, int n, f freq, f density, f stress) {
  if (n > MAXB) return 0;
  w->nb = n; w->freq = freq;
  for (int i = 0; i < n; i++) {
    const f *s = spec + i * SPEC;
    Body *b = &w->b[i];
    f L = s[7], c, ia, it;
    V A = v3(s[1], s[2], s[3]), d = v3(s[4], s[5], s[6]);
    solid(L, s[8], s[9], density, &b->m, &c, &ia, &it);
    b->mi = 1.0 / b->m; b->i1 = 1.0 / ia; b->i2 = 1.0 / it;
    b->ca = c; b->cb = L - c; b->ra = s[8]; b->rb = s[9];
    b->x = mad(A, d, c); b->q = aim(d);
    b->xp = b->x; b->qp = b->q; b->rest = b->q;
    b->v = b->w = b->rA = b->rB = v3(0, 0, 0);
    b->load = b->loadNow = b->lnA = b->lnB = 0.0;
    int p = (int)s[0];
    b->parent = p;
    b->touchA = p < 0;
    w->mass += b->m;
    if (p >= 0) {
      Body *a = &w->b[p];
      Joint *j = &w->j[w->nj++];
      Q ic = conj(a->q);
      j->p = p; j->c = i;
      j->ap = rot(ic, sub(A, a->x));
      j->s = rot(ic, v3(s[10], s[11], s[12]));
      j->l = rot(ic, v3(s[13], s[14], s[15]));
      j->rel = qmul(ic, b->q);
      j->side = s[16];
      j->ampS = s[17]; j->phS = s[18]; j->ampL = s[19]; j->phL = s[20];
      j->harm = s[21]; j->skew = s[22];
      j->steer = s[24]; j->pitch = s[25]; j->roll = s[26]; j->touch = s[27];
      /* Torque of a real muscle: stress x area x lever. A third of the section pulls each way,
         on a lever of half the radius. */
      f r = s[28];
      j->tmax = stress * (0.35 * PI * r * r) * (0.5 * r) * s[23];
      j->kp = j->tmax / 0.30;
      j->kd = j->kp * 0.045;
      j->clock = j->s0 = j->s1 = j->l0 = j->l1 = 0;
    }
  }
  centre(w);
  w->peak = 0.0;
  /* limbs that already overlap when standing still are treated as one lump of flesh */
  for (int i = 0; i < n; i++) for (int k = 0; k < n; k++) {
    Body *b1 = &w->b[i], *b2 = &w->b[k];
    int skip = k == i || b1->parent == k || b2->parent == i;
    if (!skip) {
      V p1, d1, p2, d2; f s, t;
      ends(b1, &p1, &d1); ends(b2, &p2, &d2);
      f d = closest(p1, d1, p2, d2, &s, &t);
      skip = d < 1.02 * (b1->ra + (b1->rb - b1->ra) * s + b2->ra + (b2->rb - b2->ra) * t);
    }
    w->ex[i][k] = skip;
  }
  return n;
}

/* ------------------------------------------------------------------ what JavaScript may ask */

EXPORT int status(World *w) { return w->status; }
EXPORT f score(World *w) { return w->score; }
EXPORT f start_x(World *w) { return w->start; }
EXPORT f mass(World *w) { return w->mass; }
EXPORT f work(World *w) { return w->work; }
EXPORT f top_speed(World *w) { return w->peak; }
EXPORT int frame(World *w) { return w->frame; }
EXPORT f com(World *w, int k) { return k == 0 ? w->comx : k == 1 ? w->comy : w->comz; }
EXPORT f load(World *w, int i) { return w->b[i].loadNow; }
EXPORT f sin64(f a) { return sine(a); }
EXPORT f cos64(f a) { return cosine(a); }

/* a visitor's finger: pull one limb towards a point */
EXPORT void tug(World *w, int i, f x, f y, f z, f k) {
  Body *b = &w->b[i];
  V d = sub(v3(x, y, z), b->x);
  b->v = add(mul(b->v, 0.9), mul(d, k));
}

/* limb transforms as x y z qx qy qz qw, single precision, for drawing */
static float pose[MAXB * 7];
EXPORT float *pose_ptr(void) { return pose; }
EXPORT void write_pose(World *w) {
  for (int i = 0; i < w->nb; i++) {
    Body *b = &w->b[i]; float *o = pose + i * 7;
    o[0] = b->x.x; o[1] = b->x.y; o[2] = b->x.z; o[3] = b->q.x; o[4] = b->q.y; o[5] = b->q.z; o[6] = b->q.w;
  }
}

/* total energy (J), momentum along an axis, worst joint gap (m): used by the tests */
EXPORT f energy(World *w) {
  f e = 0;
  for (int i = 0; i < w->nb; i++) {
    Body *b = &w->b[i]; V a = axis(b->q); f wa = dot(a, b->w), ww = dot(b->w, b->w);
    e += 0.5 * b->m * dot(b->v, b->v) + 0.5 * (wa * wa / b->i1 + (ww - wa * wa) / b->i2) + b->m * w->g * b->x.y;
  }
  return e;
}
EXPORT f momentum(World *w, int k) {
  V p = v3(0, 0, 0);
  for (int i = 0; i < w->nb; i++) p = mad(p, w->b[i].v, w->b[i].m);
  return k == 0 ? p.x : k == 1 ? p.y : p.z;
}
EXPORT f gap(World *w) {
  f m = 0;
  for (int i = 0; i < w->nj; i++) {
    Joint *j = &w->j[i]; Body *b1 = &w->b[j->p], *b2 = &w->b[j->c];
    m = maxf(m, len(sub(add(b1->x, rot(b1->q, j->ap)), mad(b2->x, axis(b2->q), -b2->ca))));
  }
  return m;
}
