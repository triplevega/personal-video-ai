"""Bounded local audio effects. Filter parameters are numeric or enumerated only."""
from pydantic import BaseModel, ConfigDict, Field

from . import preview_export as ff


class TrackFX(BaseModel):
    model_config = ConfigDict(extra="forbid")
    enabled: bool = Field(default=True, strict=True)
    low_db: ff.Number = Field(default=0, ge=-12, le=12)
    mid_db: ff.Number = Field(default=0, ge=-12, le=12)
    high_db: ff.Number = Field(default=0, ge=-12, le=12)
    drive: ff.Number = Field(default=0, ge=0, le=1)
    compress: ff.Number = Field(default=0, ge=0, le=1)
    comp_threshold: ff.Number = Field(default=-18, ge=-40, le=0)
    comp_ratio: ff.Number = Field(default=4, ge=1, le=12)
    comp_attack: ff.Number = Field(default=8, ge=.1, le=100)
    comp_release: ff.Number = Field(default=120, ge=20, le=1000)
    crush: ff.Number = Field(default=0, ge=0, le=1)
    bits: int = Field(default=10, ge=4, le=16, strict=True)
    downsample: int = Field(default=2, ge=1, le=12, strict=True)
    modulation: str = Field(default="none", pattern="^(none|chorus|flanger|phaser)$")
    mod_amount: ff.Number = Field(default=.25, ge=0, le=1)
    mod_rate: ff.Number = Field(default=.5, ge=.1, le=2)
    delay_mix: ff.Number = Field(default=0, ge=0, le=1)
    delay_ms: ff.Number = Field(default=174, ge=30, le=1000)
    feedback: ff.Number = Field(default=.35, ge=0, le=.8)


def tonal_filters(fx: TrackFX | None) -> str:
    if fx is None or not fx.enabled:
        return ""
    f=[]
    if fx.low_db: f.append(f"bass=f=100:g={fx.low_db:.3f}")
    if fx.mid_db: f.append(f"equalizer=f=1000:t=q:w=1:g={fx.mid_db:.3f}")
    if fx.high_db: f.append(f"treble=f=6000:g={fx.high_db:.3f}")
    if fx.compress:
        threshold=10**(fx.comp_threshold/20)
        f.append(f"acompressor=threshold={threshold:.8f}:ratio={fx.comp_ratio:.4f}:attack={fx.comp_attack:.4f}:release={fx.comp_release:.4f}:makeup={1+fx.compress*.4:.5f}:mix={fx.compress:.6f}:detection=peak")
    if fx.drive:
        f.append(f"volume={1+7*fx.drive:.6f}")
        f.append(f"asoftclip=type=tanh:threshold=1:output={1/(1+2*fx.drive):.6f}:oversample=2")
    if fx.crush:
        f.append(f"acrusher=bits={fx.bits}:samples={fx.downsample}:mix={fx.crush:.6f}:aa=0.65")
    return "".join(","+x for x in f)


def _delay_taps(fx: TrackFX) -> list[float]:
    if not fx.delay_mix: return []
    return [fx.delay_mix*.8*fx.feedback**i for i in range(4) if fx.delay_mix*.8*fx.feedback**i>=.001]


def time_filters(fx: TrackFX | None, span: float, remaining: float) -> tuple[str,float]:
    """Returns extra filter chain and duration including bounded, audible tails."""
    if fx is None or not fx.enabled:
        return "",span
    f=[]
    tail=0.
    m=fx.mod_amount
    if fx.modulation!="none" and m>0:
        tail=.08
        f.append("apad=pad_dur=0.080000")
        if fx.modulation=="chorus":
            f.append(f"chorus=in_gain=0.9:out_gain={.95-.2*m:.6f}:delays=24|37:decays={.55*m:.6f}|{.42*m:.6f}:speeds={fx.mod_rate:.4f}|{min(2.,fx.mod_rate*1.13):.4f}:depths={2+5*m:.4f}|{3+5*m:.4f}")
        elif fx.modulation=="flanger":
            f.append(f"flanger=delay=2:depth={1+8*m:.5f}:regen={35*m:.5f}:width={100*m:.5f}:speed={fx.mod_rate:.4f}:phase=50:interp=quadratic")
        else:
            f.append(f"aphaser=in_gain=0.9:out_gain=0.85:delay={1+3*m:.5f}:decay={.7*m:.6f}:speed={fx.mod_rate:.4f}:type=sinusoidal")
    taps=_delay_taps(fx)
    if taps:
        delays="|".join(f"{fx.delay_ms*(i+1):.3f}" for i in range(len(taps)))
        decays="|".join(f"{x:.6f}" for x in taps)
        f.append(f"aecho=in_gain=1:out_gain={1/(1+.35*sum(taps)):.6f}:delays={delays}:decays={decays}")
        tail+=fx.delay_ms*len(taps)/1000
    if not f:
        return "",span
    new_span=min(remaining,span+tail)
    f.extend(["apad",f"atrim=duration={new_span:.6f}"])
    return "".join(","+x for x in f),new_span
