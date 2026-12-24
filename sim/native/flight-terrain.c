// Heightfield renderer shared by the cockpit and chase views.
// Keep its sampling, color packing, and occlusion depth in sync with
// rasterFlightTerrainJs in src/flight-view-scenery.js (the JavaScript fallback).
#include <stdint.h>

__attribute__((import_module("env"), import_name("exp")))
extern double fog_exp(double x);

typedef struct {
    double ux, uy;
    double east_to_grid, north_to_grid;
    double eye, sin_h, cos_h, sin_p, cos_p;
    double focal, near, maximum_elevation, sqrt_night_intensity;
    double coast_x0, coast_y0, coast_kx, coast_ky;
    double fine_x0, fine_y0, fine_kx, fine_ky;
    double sun_e, sun_n, sun_up, sun_direct;
} Camera;

enum { REGIONAL = 1, NIGHT = 2, ROADS = 4 };

typedef struct {
    double distance, base_depth, fog;
} RayStep;

// Starting at 2 m, even the finer step clears 125 km in 308 steps.
static RayStep steps[384];

static inline double channel(const uint8_t *top, const uint8_t *bottom,
                             double tl, double tr, double bl, double br) {
    return tl * top[0] + tr * top[4] + bl * bottom[0] + br * bottom[4];
}

static inline double maximum(double a, double b) {
    return a > b ? a : b;
}

void raster(int width, int height, int tex_width, int tex_height,
            const uint8_t *mask, const int16_t *heights,
            const uint8_t *coast, int coast_size, const int16_t *fine, int fine_width, int fine_height,
            uint32_t *colors, float *depths, unsigned flags, const Camera *camera) {
    const int regional = flags & REGIONAL, night = flags & NIGHT;
    const int pixel_count = width * height;
    for (int i = 0; i < pixel_count; i++) {
        colors[i] = 0;
        depths[i] = __builtin_inff();
    }

    const double bottom_slope = height / (2 * camera->focal);
    const double start = maximum(2, (camera->eye - (heights ? camera->maximum_elevation : 0)) *
                                 (camera->cos_p + bottom_slope * camera->sin_p) /
                                 maximum(.05, bottom_slope * camera->cos_p - camera->sin_p) * .95);
    const double growth = camera->eye > 600 ? 1.024 : 1.043;
    int count = 0;
    for (double d = start; d < 125000; d = d * growth + 2) {
        steps[count++] = (RayStep){d, d * camera->cos_p - camera->eye * camera->sin_p,
                                  1 - fog_exp(-d / (night ? 34000 : 68000))};
    }

    for (int x = 0; x < width; x++) {
        const double slope = (x + .5 - width / 2.) / camera->focal;
        int limit = height;
        double prev_r = 0, prev_g = 0, prev_b = 0;
        for (int step = 0; step < count && limit > 0; step++) {
            const double d = steps[step].distance;
            double lateral = slope * steps[step].base_depth;
            double px = camera->ux + (camera->sin_h * d + camera->cos_h * lateral) * camera->east_to_grid;
            double py = camera->uy + (camera->cos_h * d - camera->sin_h * lateral) * camera->north_to_grid;
            if (!(px >= 0 && py >= 0 && px < tex_width - 1 && py < tex_height - 1)) continue;
            int ix = (int)px, iy = (int)py;
            int index = iy * tex_width + ix;
            double elevation = 0, gx = 0, gy = 0;
            int fine_shade = 0;
            if (heights) {
                const int16_t *dem = heights;
                int i = index, stride = tex_width;
                double fx = px - ix, fy = py - iy;
                if (fine) {
                    const double u = camera->fine_x0 + px * camera->fine_kx, v = camera->fine_y0 + py * camera->fine_ky;
                    if (u >= 0 && v >= 0 && u < fine_width - 1 && v < fine_height - 1) {
                        dem = fine; stride = fine_width; i = (int)v * stride + (int)u;
                        fx = u - (int)u; fy = v - (int)v; fine_shade = 1;
                    }
                }
                const double za = dem[i], zb = dem[i+1], zc = dem[i+stride], zd = dem[i+stride+1];
                elevation = (1 - fy) * (za + fx * (zb - za)) + fy * (zc + fx * (zd - zc));
                if (fine_shade) {
                    gx = ((1-fy)*(zb-za)+fy*(zd-zc))*camera->east_to_grid*camera->fine_kx;
                    gy = ((1-fx)*(zc-za)+fx*(zd-zb))*(-camera->north_to_grid)*camera->fine_ky;
                }
                lateral = slope * elevation * camera->sin_p;
                px += camera->cos_h * lateral * camera->east_to_grid;
                py -= camera->sin_h * lateral * camera->north_to_grid;
                if (!(px >= 0 && py >= 0 && px < tex_width - 1 && py < tex_height - 1)) continue;
                ix = (int)px;
                iy = (int)py;
                index = iy * tex_width + ix;
            }
            const double up = elevation - camera->eye;
            const double depth = camera->cos_p * d + camera->sin_p * up;
            if (depth <= camera->near) continue;
            const double projected = height / 2. - camera->focal * (camera->cos_p * up - camera->sin_p * d) / depth;
            if (!(projected < limit - .5)) continue;
            const double clamped = maximum(0, projected);
            const int whole_row = (int)clamped;
            const int row = whole_row + (clamped - whole_row >= .5);
            const double fx = px - ix, fy = py - iy;
            const double tl = (1 - fx) * (1 - fy), tr = fx * (1 - fy);
            const double bl = (1 - fx) * fy, br = fx * fy;
            const uint8_t *top = mask + index * 4;
            const uint8_t *bottom = top + tex_width * 4;
            double land = channel(top, bottom, tl, tr, bl, br) / 255;
            if (coast) {
                const double cx = camera->coast_x0 + px * camera->coast_kx;
                const double cy = camera->coast_y0 + py * camera->coast_ky;
                if (cx >= 0 && cy >= 0 && cx < coast_size - 1 && cy < coast_size - 1) {
                    const int tx = (int)cx, ty = (int)cy;
                    const double rx = cx - tx, ry = cy - ty;
                    const uint8_t *alpha = coast + (ty * coast_size + tx) * 4 + 3;
                    const uint8_t *below = alpha + coast_size * 4;
                    land = ((1 - ry) * ((1 - rx) * alpha[0] + rx * alpha[4]) +
                            ry * ((1 - rx) * below[0] + rx * below[4])) / 255;
                }
            }
            const double road = flags & ROADS ? channel(top + 1, bottom + 1, tl, tr, bl, br) / 255 : 0;
            const double urban = regional ? channel(top + 3, bottom + 3, tl, tr, bl, br) / 255 : 0;
            double shade = heights ? (channel(top + 2, bottom + 2, tl, tr, bl, br) - 126) * .75 : 0;
            if (fine_shade) {
                const double incidence = (-gx*camera->sun_e+gy*camera->sun_n+camera->sun_up)/__builtin_sqrt(1+gx*gx+gy*gy);
                shade = 74*camera->sun_direct*(incidence-camera->sun_up);
                shade = shade < -42 ? -42 : shade > 52 ? 52 : shade;
            }
            const double relief = (night ? .38 : 1) * shade, lights = urban * camera->sqrt_night_intensity;
            double r, g, b;
            if (night) {
                r = 15 + land * (13 + relief + lights * 50) + road * 22;
                g = 30 + land * (7 + relief + lights * 33) + road * 18;
                b = 39 + land * (relief + lights * 8) + road * 9;
            } else {
                r = 34 + land * (45 + relief + urban * 35) + road * 18;
                g = 77 + land * (17 + relief + urban * 17) + road * 15;
                b = 90 + land * (-18 + relief + urban * 30) + road * 14;
            }
            const double fog = steps[step].fog;
            r += fog * ((night ? 56 : 155) - r);
            g += fog * ((night ? 70 : 177) - g);
            b += fog * ((night ? 83 : 181) - b);
            if (limit == height) {
                prev_r = r;
                prev_g = g;
                prev_b = b;
            }
            const int span = limit - row;
            for (int y = row; y < limit; y++) {
                const double t = (double)(y - row) / span;
                const int i = y * width + x;
                colors[i] = 0xff000000u |
                            ((uint32_t)(int)(b + t * (prev_b - b)) << 16) |
                            ((uint32_t)(int)(g + t * (prev_g - g)) << 8) |
                            (uint32_t)(int)(r + t * (prev_r - r));
                depths[i] = (float)depth;
            }
            prev_r = r;
            prev_g = g;
            prev_b = b;
            limit = row;
        }
    }
}
