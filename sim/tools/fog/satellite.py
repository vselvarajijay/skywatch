"""Georeference GOES-West ABI visible red, cloud-mask and cloud-height samples."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import math
import re
import subprocess
import xml.etree.ElementTree as ET
from urllib.parse import urlencode

import h5py
import numpy as np
from PIL import Image
from pyproj import CRS, Transformer

BUCKET = "https://noaa-goes18.s3.amazonaws.com/"
PRODUCTS = {"visible": ("ABI-L2-CMIPC", "C02"), "mask": ("ABI-L2-ACMC", ""), "height": ("ABI-L2-ACHAC", "")}


def scan_time(value):
    return datetime.strptime(value[:13], "%Y%j%H%M%S").replace(microsecond=int(value[13:14])*100000, tzinfo=timezone.utc)


def catalog(job):
    name, product, band, hour = job
    prefix = f"{product}/{hour:%Y/%j/%H}/OR_{product}-M6{band}_G18_"
    url = BUCKET+"?"+urlencode({"list-type": 2, "prefix": prefix})
    root = ET.fromstring(subprocess.check_output(["curl", "-fsSL", "--retry", "4", "--max-time", "25", url]))
    out = {}
    for element in root.findall(".//{*}Key"):
        key = element.text
        match = re.search(r"_s(\d+)_e(\d+)_", key)
        if match:
            out[match[1]] = (scan_time(match[2]), BUCKET+key)
    return name, out


def download(url, cache):
    path = cache/url.rsplit("/", 1)[1]
    if not path.exists():
        partial = path.with_suffix(".part")
        subprocess.run(["curl", "-fsSL", "--retry", "4", "--retry-all-errors", "--max-time", "120",
                        "-o", str(partial), url], check=True)
        partial.replace(path)
    return path


def value(attr):
    return np.asarray(attr).item()


def read_grid(dataset, col, row, kind):
    # Read only the archive chunks intersecting the requested Bay crop.
    cx = np.floor(col).astype("int32")
    cy = np.floor(row).astype("int32")
    left, top, right, bottom = cx.min(), cy.min(), cx.max()+2, cy.max()+2
    if left < 0 or top < 0 or right > dataset.shape[1] or bottom > dataset.shape[0]:
        raise ValueError("Bay crop falls outside ABI fixed grid")
    raw = dataset[top:bottom, left:right]
    fill = value(dataset.attrs["_FillValue"])
    if kind == "cloud":
        samples = np.where(raw == 3, 1, np.where(raw == 2, .65, 0))
    else:
        samples = np.where(raw != fill, raw * value(dataset.attrs.get("scale_factor", 1.)) +
                           value(dataset.attrs.get("add_offset", 0.)), np.nan)
    cx -= left
    cy -= top
    if kind in {"height", "quality"}:
        return samples[cy+np.rint(row-np.floor(row)).astype(int), cx+np.rint(col-np.floor(col)).astype(int)]
    fx = col-np.floor(col)
    fy = row-np.floor(row)
    return ((1-fx)*(1-fy)*samples[cy,cx]+fx*(1-fy)*samples[cy,cx+1]+
            (1-fx)*fy*samples[cy+1,cx]+fx*fy*samples[cy+1,cx+1])


def sample(path, variable, kind, lon, lat):
    with h5py.File(path) as nc:
        proj = nc["goes_imager_projection"].attrs
        h = value(proj["perspective_point_height"])
        geos = CRS.from_proj4(f"+proj=geos +h={h} +lon_0={value(proj['longitude_of_projection_origin'])} "
                              f"+a={value(proj['semi_major_axis'])} +b={value(proj['semi_minor_axis'])} +sweep=x")
        x, y = Transformer.from_crs(4326, geos, always_xy=True).transform(lon, lat)
        def coordinate(name, axis):
            variable = nc[name]
            first = float(variable[0])*value(variable.attrs["scale_factor"])+value(variable.attrs["add_offset"])
            step = float(variable[1]-variable[0])*value(variable.attrs["scale_factor"])
            return (axis/h-first)/step
        col, row = coordinate("x", x), coordinate("y", y)
        data = read_grid(nc[variable], col, row, kind)
        dq = read_grid(nc["DQF"], col, row, "quality")
        if kind == "height":
            return np.where(dq == 0, data, np.nan)
        if kind == "cloud":
            return np.where(dq == 0, data, np.nan)
        return np.where(dq <= 1, data, np.nan)


def encode(scan, paths, dest, lon, lat, use_twilight_mask=False):
    visible = sample(paths["visible"], "CMI", "reflectance", lon, lat)
    cloudy = sample(paths["mask"], "ACM", "cloud", lon, lat)
    height = sample(paths["height"], "HT", "height", lon, lat)
    # NOAA solar position approximation normalizes changing solar illumination.
    hour = scan.hour+scan.minute/60
    gamma = 2*math.pi/365*(scan.timetuple().tm_yday-1+(hour-12)/24)
    eq = 229.18*(.000075+.001868*math.cos(gamma)-.032077*math.sin(gamma)-
                 .014615*math.cos(2*gamma)-.040849*math.sin(2*gamma))
    dec = (.006918-.399912*math.cos(gamma)+.070257*math.sin(gamma)-.006758*math.cos(2*gamma)+
           .000907*math.sin(2*gamma)-.002697*math.cos(3*gamma)+.00148*math.sin(3*gamma))
    ha = np.radians((hour*60+eq+4*lon)/4-180)
    cosz = np.sin(np.radians(lat))*math.sin(dec)+np.cos(np.radians(lat))*math.cos(dec)*np.cos(ha)
    albedo = np.clip(visible/np.maximum(cosz,.10), 0, 1)
    power = np.nan_to_num(np.sqrt(albedo))
    texture = np.clip((power-.13)/.80, 0, 1) * (cosz>0)
    low_light = use_twilight_mask and bool(np.any(cosz < math.sin(math.radians(6))))
    if low_light:
        # The operational ABI clear-sky mask and cloud-top height work at
        # night. With no usable visible texture, show the measured mask alone.
        lit = np.clip(cosz/math.sin(math.radians(6)), 0, 1)
        lit = lit*lit*(3-2*lit)*np.isfinite(visible)
        texture = .66*(1-lit) + lit*texture
        power = .50*(1-lit) + lit*power
    low = np.isfinite(height) & (height < 2000)
    rgba = np.zeros((*lat.shape,4), dtype="uint8")
    for channel, (low_channel, high_channel) in enumerate([(249,186),(242,209),(222,224)]):
        rgba[:,:,channel] = np.rint(np.where(low,low_channel,high_channel)*(.73+.27*power)).astype("uint8")
    if not (np.isfinite(cloudy) & (low_light | np.isfinite(visible))).any():
        raise ValueError(f"No valid cloud-mask and reflectance samples in {scan.isoformat()}")
    rgba[:,:,3] = np.rint(235 * np.nan_to_num(cloudy) * texture).astype("uint8")
    Image.fromarray(rgba).save(dest, "WEBP", quality=83, method=5)
    return low_light


def build_frames(cache, folder, bounds, start, duration, use_twilight_mask=False):
    folder.mkdir(exist_ok=True, parents=True)
    earliest = (start-timedelta(minutes=15)).replace(minute=0, second=0)
    hours = [earliest+timedelta(hours=i) for i in range(1+int((start+timedelta(seconds=duration)-earliest).total_seconds()//3600))]
    products = {k:{} for k in PRODUCTS}
    jobs = [(name, product, band, hour) for hour in hours for name, (product, band) in PRODUCTS.items()]
    with ThreadPoolExecutor(5) as pool:
        for name, entries in pool.map(catalog, jobs):
            products[name].update(entries)
    complete = set.intersection(*(set(d) for d in products.values()))
    available = sorted((max(data[key][0] for data in products.values()), key) for key in complete)
    planned = []
    for sec in range(0, duration+1, 900):
        target = start+timedelta(seconds=sec)
        end, key = max(item for item in available if item[0] <= target)
        if (target-end).total_seconds() > 900:
            # Some ABI scans are missing one of the three products. For an
            # interior sample use the next complete scan at its actual time.
            next_scan = next((item for item in available if item[0] > target), None)
            if not 0 < sec < duration or next_scan is None or (next_scan[0]-target).total_seconds() > 900:
                raise ValueError(f"Satellite coverage gap at {target}")
            end, key = next_scan
        if not planned or end > planned[-1][0]:
            planned.append((end,key))
    west,south,east,north=bounds
    w=350
    merc=lambda lat: math.asinh(math.tan(math.radians(lat)))
    h=round(w*(merc(north)-merc(south))/math.radians(east-west))
    latitudes=np.degrees(np.arctan(np.sinh(merc(north)-(np.arange(h)+.5)*(merc(north)-merc(south))/h)))
    lon,lat=np.meshgrid(west+(np.arange(w)+.5)*(east-west)/w,latitudes)
    def make(item):
        end,key=item
        links={name:entries[key][1] for name,entries in products.items()}
        name=f"goes18-{end:%Y%m%dT%H%M%SZ}.webp"
        paths={name:download(url,cache) for name,url in links.items()}
        low_light = encode(end,paths,folder/name,lon,lat,use_twilight_mask)
        print(f"Cloud scan {end:%H:%M:%S}Z",flush=True)
        frame = dict(sec=(end-start).total_seconds(), utc=end.isoformat(timespec="milliseconds").replace("+00:00","Z"), file=f"{folder.name}/{name}",
                     sourceURL=links["visible"], maskURL=links["mask"], heightURL=links["height"])
        if low_light:
            frame["lowLight"] = True
        return frame
    with ThreadPoolExecutor(4) as pool:
        return list(pool.map(make, planned))
