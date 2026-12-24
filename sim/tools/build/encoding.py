import gzip, json, math
def encode_time(t): return int(t) if t==int(t) else t
def track(obj):
    segs=[]
    current=[]
    breaks=set(obj['breaks'])
    for t,lat,lon,alt,speed,bearing in obj['points']:
        in_air=isinstance(alt,(int,float))
        if current and (not in_air or t in breaks or t-current[-1][0]>90):
            segs.append(current); current=[]
        if in_air:
            current.append([encode_time(t),round(lat*10000),round(lon*10000),alt,speed,bearing])
    if current: segs.append(current)
    row = [obj['id'],obj['registration'],obj['type'],obj['callsigns'],segs]
    if obj.get('category') == 'A7':
        row.append('A7')
    return row


def compact_segment(seg,xy_limit,alt_limit):
    out=[seg[0]]
    if len(seg)==1: return out
    i=0
    while i<len(seg)-1:
        start=seg[i]; end_index=i+1
        for j in range(i+2,len(seg)):
            end=seg[j]; duration=end[0]-start[0]
            if duration>90:break
            lon_scale=11.12*math.cos(math.radians((start[1]+end[1])/20000))
            for q in seg[i+1:j]:
                u=(q[0]-start[0])/duration
                dy=(start[1]+(end[1]-start[1])*u-q[1])*11.12
                dx=(start[2]+(end[2]-start[2])*u-q[2])*lon_scale
                dz=start[3]+(end[3]-start[3])*u-q[3]
                if dx*dx+dy*dy>xy_limit*xy_limit or abs(dz)>alt_limit:break
            else:
                end_index=j
                continue
            break
        out.append(seg[end_index]); i=end_index
    return out
def count(d):return sum(len(seg) for row in d for seg in row[4])
