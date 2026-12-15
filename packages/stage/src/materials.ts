// All stage distances are millimeters. Store display RGB in the film buffer.
const light = /* glsl */ `
uniform mat4 uLightVP;
uniform highp sampler2DShadow uShadow;
uniform sampler2D uBlockers;
uniform vec2 uLamp;
uniform sampler2D uNoise;
uniform vec3 uKeyLight;
varying vec3 P;
const float PI=3.14159265;
float sat(float x){return clamp(x,0.,1.);}
float fall(float v){return 1./(1.+v*v);}
float grid(vec3 p){
  vec3 i=floor(p); vec3 f=fract(p);
  f=f*f*(3.-2.*f);
  vec2 uv=i.xy+f.xy+vec2(35.,71.)*i.z+0.5;
  return mix(texture2D(uNoise,uv/256.).x,texture2D(uNoise,(uv+vec2(35.,71.))/256.).x,f.z);
}
vec2 disk(int i,int n){
  float v=float(i)+.5;
  return sqrt(v/float(n))*vec2(cos(v*2.399963),sin(v*2.399963));
}
float lightAt(vec3 pos,float slope,float spread){
  vec4 clip=uLightVP*vec4(pos,1.);
  vec3 q=clip.xyz/clip.w*.5+.5;
  if(any(lessThan(q,vec3(0.)))||any(greaterThan(q,vec3(1.))))return 1.;
  // A wide search finds a raised wrist. Give nearby surfaces priority
  // so its shadow doesn't blur a fingertip touching the key.
  vec2 wide=textureLod(uBlockers,q.xy,5.25).rg;
  if(wide.g<.0001)return 1.;
  vec2 fine=textureLod(uBlockers,q.xy,3.1).rg;
  vec2 depth=mix(wide,fine,smoothstep(0.,.48,fine.g));
  float bias=(.14+.27*slope)/clip.w;
  float gap=clamp(q.z-depth.r/max(depth.g,.0001)-bias,0.,.072);
  vec2 ext=.00039+gap*uLamp*spread;
  float seed=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))*6.283185;
  float s=sin(seed),c=cos(seed);
  mat2 turn=mat2(c,s,-s,c);
  float result=0.;
  #ifdef MOBILE
  const int samples=12;
  #else
  const int samples=24;
  #endif
  for(int j=0;j<samples;j++){
    vec2 offset=turn*disk(j,samples)*ext;
    result+=texture(uShadow,vec3(q.xy+offset,q.z-bias));
  }
  return result/float(samples);
}
`

export const pianoVertex = /* glsl */ `
attribute vec2 aPart;
uniform vec2 uTravel[88];
varying vec3 P;
varying vec4 source;
varying vec3 R;
varying vec2 part;
varying float travel;
void main(){
  part=aPart;
  vec2 key=uTravel[int(aPart.x)];
  float tag=aPart.y;
  float angle=0.;
  vec2 pivot=vec2(-15.,-222.);
  travel=0.;
  if(tag>.5) {
    angle=.0454*key.x;
    travel=key.x;
    if(tag==2.) {angle=-.096*key.x;pivot=vec2(62.,-389.);}
    if(tag==3.) {angle=-.284*key.y;pivot=vec2(150.,-357.);travel=key.y;}
  }
  R=position;
  P=position;
  float c=cos(angle),s=sin(angle);
  P.yz=pivot+mat2(c,s,-s,c)*(P.yz-pivot);
  source=projectionMatrix*modelViewMatrix*vec4(position,1.);
  gl_Position=projectionMatrix*modelViewMatrix*vec4(P,1.);
}
`
export const pianoId = /* glsl */ `
varying vec2 part;
void main(){gl_FragColor=vec4(part/255.,0.,1.);}
`

export const pianoFragment =
  light +
  /* glsl */ `
varying vec4 source;
varying vec3 R;
varying vec2 part;
varying float travel;
uniform sampler2D uRest;
uniform sampler2D uRestDepth;
uniform sampler2D uLit;
uniform sampler2D uEmpty;
uniform sampler2D uMirror;
uniform sampler2D uMirrorDepth;
uniform mat4 uMirrorVP;
uniform bool uHands;
uniform vec2 uTravel[88];
uniform vec3 uPads[10];
uniform vec3 uKnuckles[10];
uniform vec3 uPalms[2];

float zdist(float z){return (10.*6000.)/(6000.-z*(6000.-10.));}
vec2 screen(vec4 p){return p.xy/p.w*.5+.5;}
// The mirror camera sits below the resting white caps. Trace from the
// actual key plane to the reflected hand to correct for height and tilt.
vec3 reflectHand(vec3 c,vec3 n,vec3 view,bool black){
  if(n.y<.96)return c;
  vec4 start=uMirrorVP*vec4(P,1.);
  vec4 ray=uMirrorVP*vec4(reflect(-view,n),0.);
  vec2 uv=screen(start+ray*44.);
  float z=zdist(textureLod(uMirrorDepth,uv,0.).r);
  float distanceToHand=clamp((z-start.w)/max(.1,ray.w),0.,230.);
  uv=screen(start+ray*distanceToHand);
  if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.))))return c;
  float blur=log2(1.12+distanceToHand*(black?.055:.034));
  vec4 r=textureLod(uMirror,uv,blur);
  float fresnel=.036+.87*pow(1.-sat(dot(n,view)),5.);
  // RGB is already weighted by coverage at the edges of the reflection.
  vec3 reflected=r.rgb*r.rgb/max(r.a,.001);
  float masked=black?.91:min(.54,.039+1.18*fresnel);
  return sqrt(c*c*(1.-masked*r.a)+reflected*fresnel);
}
float contactShade(){
  float ambient=1.;
  for(int j=0;j<2;j++){
    vec3 d=P-uPalms[j];
    if(dot(d,d)>42025.)continue;
    ambient*=1.-.51*fall(length(d*vec3(.68,1.,.77))*.024);
    for(int i=j*5;i<j*5+5;i++){
      // A capsule follows each finger from the last pad towards the
      // knuckle. Its solid angle rises rapidly just before contact.
      vec3 a=uPads[i]-P, axis=uKnuckles[i]-uPads[i];
      vec3 gap=a+axis*sat(-dot(axis,a)/max(.1,dot(axis,axis)));
      float radius=i%5==0 ? 9.1 : (i%5==4 ? 6.3 : 7.4);
      ambient*=1.-.78*sat(radius*radius/max(dot(gap,gap),1.));
    }
  }
  return ambient;
}
// Shade faces of the levers, wippens and hammers that were hidden in the rest
// image. Match each part's wood, felt or metal finish and darken recessed areas.
vec3 revealedAction(vec3 n,vec3 l,vec3 v,float group,float diffuse){
  float depth=-R.z;
  float open=1.;
  vec3 finish=vec3(.58,.44,.31);
  float metal=0.;
  if(group==1.){
    if(R.y>18.5){finish=vec3(.62,.45,.18);metal=.7;}
    open=1.-.62*smoothstep(212.,353.,depth);
  }else if(group==2.){
    if(R.y<49.2){
      finish=R.y<46.3?vec3(.07,.06,.06):vec3(.11,.26,.18);
      open=.62;
    }else if(R.y<71.5){
      finish=vec3(.59,.45,.32);
      open=1.-.62*smoothstep(320.,368.,depth);
    }else if(R.y<126.5){
      if(depth>328.){
        finish=vec3(.28,.21,.15);
        open=.32;
      }else if(R.y>99.&&R.y<119.&&depth<317.){
        finish=vec3(.56,.50,.44);
        open=.78;
      }else{
        finish=vec3(.56,.49,.43);
        metal=.82;
        open=1.-.45*smoothstep(312.,328.,depth);
      }
    }else{
      if(depth>333.){
        finish=vec3(.28,.21,.15);
        open=.32;
      }else{
        float back=309.3-.21*(R.y-142.25);
        if(depth>back+3.6){
          finish=vec3(.44,.32,.22);
          open=.74;
        }else if(depth>back){
          finish=vec3(.10,.24,.16);
          open=.68;
        }else{
          finish=vec3(.61,.46,.33);
          open=.92;
        }
      }
    }
  }else{
    if(R.y<166.){
      finish=depth>335.?vec3(.26,.19,.14):vec3(.48,.36,.26);
      open=depth>335.?.36:.78;
    }else if(R.y<258.){
      finish=vec3(.42,.32,.23);
      open=.58+.22*smoothstep(225.,258.,R.y);
    }else{
      float felt=smoothstep(336.,344.,depth);
      finish=mix(vec3(.61,.46,.33),vec3(.73,.67,.59),felt);
      open=.95;
    }
  }
  vec3 fill=finish*vec3(.45,.32,.18);
  vec3 key=finish*vec3(.55,.52,.48)*diffuse;
  float spec=pow(sat(dot(n,normalize(l+v))),28.);
  vec3 metallic=finish*vec3(.92,.85,.78)*(.32+.48*diffuse+.55*spec);
  return open*mix(fill+key,metallic,metal);
}
void main(){
  vec3 p=source.xyz/source.w*.5+.5;
  vec2 uv=p.xy;
  vec3 c=texture2D(uLit,uv).rgb;
  vec2 restTag=floor(texture2D(uRest,uv).rg*255.+.5);
  vec2 restMovement=uTravel[int(restTag.x)];
  bool uncovered=restTag.y>.5&&(restTag.y==3.?restMovement.y:restMovement.x)>.001;
  float group=floor(part.y+.5);
  vec3 normal=normalize(cross(dFdx(P),dFdy(P)));
  if(group<.5){
    if(uncovered)c=texture2D(uEmpty,uv).rgb;
    if(uHands&&P.y<22.&&P.z> -271.)c*=.51+.49*lightAt(P,0.,1.);
    gl_FragColor=vec4(c,1.);
    return;
  }
  vec3 view=normalize(cameraPosition-P);
  vec3 l=normalize(uKeyLight-P);
  float diffuse=max(0.,dot(l,normal));
  float dz=source.w-zdist(texture2D(uRestDepth,uv).r);
  float pc=mod(floor(part.x+.5)+21.,12.);
  bool black=pc==1.||pc==3.||pc==6.||pc==8.||pc==10.;
  bool behind=distance(part,restTag)>.5||dz>3.;
  if(group!=4. && !behind){
    // Cycles anti-aliases across part silhouettes in uLit. If a closer moved
    // part touched this pixel at rest, avoid bleeding its bright edge here.
    vec2 px=vec2(1./1920.,1./1080.);
    for(int i=0;i<4;i++){
      vec2 o=i==0?vec2(px.x,0.):i==1?vec2(-px.x,0.):i==2?vec2(0.,px.y):vec2(0.,-px.y);
      vec2 nt=floor(texture2D(uRest,uv+o).rg*255.+.5);
      if(distance(part,nt)>.5 && nt.y>.5){
        vec2 nm=uTravel[int(nt.x)];
        if((nt.y==3.?nm.y:nm.x)>.001){
          float ndz=source.w-zdist(texture2D(uRestDepth,uv+o).r);
          if(ndz>2.){behind=true;uncovered=true;dz=max(dz,ndz);break;}
        }
      }
    }
  }
  // A moving key uncovers the side of its stationary neighbour. The rest
  // image has the wrong colour here because it shows the key in front.
  if(group==4. && behind && dz>.35 && (uncovered||travel>.001)){
    float inside=smoothstep(0.,9.,-R.y);
    vec3 cap=vec3(.792,.747,.677);
    float grain=grid(R*vec3(.54,1.2,.029))-.5;
    vec3 core=vec3(.617,.486,.361)*(1.+.139*grain);
    bool facing=R.y> -2.04||R.z> -3.85;
    vec3 finish=black ? vec3(.047,.042,.037) : (facing ? cap : core);
    vec3 base=finish*(.56+.39*diffuse)*(1.-.46*inside);
    c=mix(c,base,smoothstep(.35,1.47,dz));
  } else if(group!=4. && behind && dz>.35 && (uncovered||travel>.001)) {
    vec3 base=revealedAction(normal,l,view,group,diffuse);
    c=mix(c,base,smoothstep(.35,1.6,dz));
  }
  // Keep the grain fixed to each lever as it rocks. The tiny differences
  // between adjacent blanks survive the camera's shallow depth of field.
  float tone=fract((floor(part.x+.5)+1.)*.618034)-.5;
  if(group==1. && R.y<26.){
    float grain=grid(R*vec3(.93,.82,.028))-.5;
    float annual=grid(R*vec3(.27,.337,.009))-.5;
    c*=(1.+grain*.137+annual*.19)*(.99+tone*vec3(.068,.099,.114));
  } else if(group==2. && R.y>123.){
    float grain=grid(R*vec3(.739,.059,.49))-.5;
    c*=.986+grain*.148+tone*vec3(.077,.119,.142);
  } else if(group==3. && R.y>250.){
    float felt=smoothstep(334.,342.,-R.z);
    float nap=grid(R*1.148)-.5;
    c*=1.+tone*.067+felt*nap*.133;
    c=mix(c,vec3(dot(c,vec3(.34,.55,.11))),felt*.104);
  }
  if(group==4.||group==1.){
    if(uHands){
      float vis=lightAt(P,1.-diffuse,1.);
      float ao=contactShade();
      c*=sqrt(mix(vec3(.112,.104,.111),vec3(1.),vis));
      c*=mix(vec3(ao),vec3(sqrt(ao)),.4*vis);
    }
    if(group==4.){
      if(black) {
        c=mix(c,vec3(dot(c,vec3(.28,.63,.09))),.38)*vec3(.88,.932,.969);
      }else {
        c*=vec3(1.095,1.096,1.077)+tone*vec3(.011,.019,.029);
      }
      if(uHands)c=reflectHand(c,normal,view,black);
    }
    c*=1.-.114*travel;
  } else if(travel>.0){
    c*=1.+travel*(group==3.?-.22:.05);
  }
  gl_FragColor=vec4(c,1.);
}
`

const skinning = /* glsl */ `
uniform vec4 uBones[34];
attribute vec4 aWeight;
attribute vec4 aJoint;
vec3 rotate(vec4 q,vec3 p){
  return p+2.*cross(q.xyz,cross(q.xyz,p)+q.w*p);
}
vec4 deform(out vec3 pos,out vec3 direction){
  vec4 first=uBones[2*int(aJoint.x)];
  vec4 q=vec4(0.),d=vec4(0.);
  for(int i=0;i<4;i++){
    int j=2*int(aJoint[i]);
    // q and -q encode the same rotation. Blend along the shorter arc.
    float w=dot(first,uBones[j])<0.?-aWeight[i]:aWeight[i];
    q+=w*uBones[j];
    d+=w*uBones[j+1];
  }
  float scale=inversesqrt(dot(q,q));
  q*=scale;
  d*=scale;
  vec3 move=2.*(q.w*d.xyz-d.w*q.xyz+cross(q.xyz,d.xyz));
  pos=(modelMatrix*vec4(rotate(q,position)+move,1.)).xyz;
  direction=mat3(modelMatrix)*rotate(q,normal);
  return q;
}
`
export const skinVertex =
  skinning +
  /* glsl */ `
attribute vec4 aSkin;
varying vec3 P,N,S;
varying vec4 bio;
void main(){
  deform(P,N);
  S=position;
  bio=aSkin;
  gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
}
`
// Fine hairs follow the same bones as their roots. Keep a pixel-wide ribbon
// and vary its coverage so a backlit hair survives at video resolution.
export const hairVertex =
  skinning +
  /* glsl */ `
attribute vec4 aStrand;
uniform float uFrameHeight;
uniform bool uShadowPass,uReflection;
uniform vec3 uKeyLight;
varying vec4 tint;
varying vec2 stroke;
void main(){
  if(uShadowPass||uReflection){gl_Position=vec4(2.,2.,2.,1.);return;}
  vec3 p,n;
  vec4 rotation=deform(p,n);
  vec3 t=mat3(modelMatrix)*rotate(rotation,aStrand.xyz);
  vec3 view=normalize(cameraPosition-p);
  vec3 l=normalize(uKeyLight-p);
  stroke=uv;
  float curve=sin(uv.y*2.63)*length(t)*aStrand.w;
  p+=uv.y*t+(curve-.075)*n;
  float pixel=2.*(-(viewMatrix*vec4(p,1.)).z)/(uFrameHeight*projectionMatrix[1][1]);
  float radius=max(.093,.73*pixel);
  vec3 width=normalize(cross(t,view));
  gl_Position=projectionMatrix*viewMatrix*vec4(p+width*uv.x*radius,1.);
  float rim=pow(1.-abs(dot(n,view)),2.);
  float lit=smoothstep(-.29,.77,dot(n,l));
  float glint=clamp(lit*(.46+rim)+.18*rim,0.,1.);
  tint=vec4(mix(vec3(.097,.058,.046),vec3(1.,.854,.689),glint),
            (.052+.025*rim)/radius);
}
`
export const hairFragment = /* glsl */ `
varying vec4 tint;
varying vec2 stroke;
void main(){
  float opacity=(1.-abs(stroke.x))*(1.-stroke.y*stroke.y);
  gl_FragColor=vec4(tint.rgb,tint.a*opacity);
}
`
export const clothVertex = /* glsl */ `
attribute vec3 aCloth;
varying vec3 cloth;
varying vec3 P,N,S;
void main(){
  vec4 v=modelMatrix*vec4(position,1.);
  P=v.xyz;
  N=mat3(modelMatrix)*normal;
  S=position;
  cloth=aCloth;
  gl_Position=projectionMatrix*viewMatrix*v;
}
`

const actorLight =
  light +
  /* glsl */ `
varying vec3 N,S;
uniform bool uReflection;
uniform bool uShadowPass;
uniform vec3 uKeyAxis;
uniform float uShadowScale;
// Irradiance relative to the middle of the keyboard, including the spread
// of the softbox. The lamp moves to the opposite side with the camera.
float keyPower(vec3 l){
  vec3 middle=uKeyLight-vec3(0.,60.,-60.);
  float facing=sat(dot(l,uKeyAxis));
  float spread=sqrt(max(0.,1.-facing*facing))/max(.1,facing);
  return clamp((1.-.65*spread)*dot(middle,middle)/dot(uKeyLight-P,uKeyLight-P),.22,1.51);
}
float highlight(vec3 n, vec3 h,float roughness){
  float nh=max(.001,dot(n,h));
  float a=roughness*roughness;
  float d=(a-1.)*nh*nh+1.;
  return a/(PI*d*d);
}
`

export const skinFragment =
  actorLight +
  /* glsl */ `
varying vec4 bio;
uniform vec3 uPads[10];
uniform vec3 uKnuckles[10];
uniform vec3 uPalms[2];

float occlusion(vec3 p,vec3 n){
  float energy=1.;
  for(int i=0;i<10;i++){
    vec3 a=uKnuckles[i], d=uPads[i]-a;
    float u=sat(dot(p-a,d)/max(.1,dot(d,d)));
    vec3 gap=a+u*d-p;
    float r=1./max(52.,dot(gap,gap));
    float weight=sat(dot(gap,n)*sqrt(r));
    energy*=1.-weight*min(.8,r*63.);
  }
  for(int i=0;i<2;i++){
    vec3 gap=uPalms[i]-p;
    float r=1./max(841.,dot(gap,gap));
    energy*=1.-sat(dot(gap,n)*sqrt(r))*r*612.;
  }
  return energy;
}

// The same light-space map that casts the shadow also gives the path length
// through a backlit finger. A distant blocker transmits almost no light.
vec3 transmission(vec3 pos){
  vec4 clip=uLightVP*vec4(pos,1.);
  vec3 q=clip.xyz/clip.w*.5+.5;
  vec3 result=vec3(0.);
  #ifdef MOBILE
  const int transSamples=4;
  #else
  const int transSamples=8;
  #endif
  for(int i=0;i<transSamples;i++){
    vec2 uv=q.xy+disk(i,transSamples)*(2.2/clip.w);
    vec2 sampleDepth=textureLod(uBlockers,uv,1.45).rg;
    float gap=max(0.,q.z-sampleDepth.r/max(.0001,sampleDepth.g));
    float d=clip.w*uShadowScale*gap;
    float thickness=clip.w*d/(1.+d);
    result+=exp(-thickness*vec3(.154,.31,.42))*sampleDepth.g;
  }
  return result/float(transSamples);
}

// Sample in the rest pose so the texture moves with the hand. Adjacent slices
// have different offsets, so use the surface footprint to filter small details.
vec4 skinNoise(vec3 p){
  vec3 cell=floor(p), f=fract(p);
  f=f*f*(3.-2.*f);
  vec2 stepUV=vec2(35.,71.)/256.;
  vec2 uv=(cell.xy+f.xy+.5)/256.+cell.z*stepUV;
  vec3 a=textureLod(uNoise,uv,0.).rgb;
  vec3 b=textureLod(uNoise,uv+stepUV,0.).rgb;
  float footprint=max(length(dFdx(p)),length(dFdy(p)));
  float detail=1.-smoothstep(.85,2.4,footprint);
  return vec4(mix(vec3(.5),mix(a,b,f.z),detail),detail);
}

// Perturb the tangent plane with the derivatives of the skin height field.
vec3 relief(vec3 p,vec3 n,float h){
  vec3 dx=dFdx(p),dy=dFdy(p);
  vec3 a=cross(dy,n),b=cross(n,dx);
  float area=dot(dx,a);
  vec3 tilt=dFdx(h)*a+dFdy(h)*b;
  return normalize(n-sign(area)*tilt/max(.055,abs(area)));
}

// The extensor tendons fan from the wrist to the four knuckles. The mesh has
// their gentle relief. Light at a low angle needs a firmer ridge.
float tendons(vec3 s){
  float sum=0.;
  for(int i=0;i<4;i++){
    vec2 k=i==0?vec2(-33.9,-100.4):i==1?vec2(-10.8,-102.5):i==2?vec2(11.3,-98.8):vec2(31.3,-90.8);
    float f=float(i);
    float t=s.z/k.y;
    float a=(s.x-k.x*(.43+.56*t)-sin(t*6.+f)*1.52)/(3.2+.6*sin(t*4.4+f));
    float b=(s.z+54.+f*5.)/48.;
    sum+=exp(-a*a-b*b);
  }
  return sum;
}

void main(){
  if(uShadowPass){gl_FragColor=vec4(gl_FragCoord.z,1.,0.,1.);return;}
  vec3 n=normalize(N);
  vec3 v=normalize(cameraPosition-P);
  vec3 l=normalize(uKeyLight-P);
  // Key-top reflections are heavily mip-blurred, so skip high-frequency pores,
  // subsurface transmission, and 24-tap PCF shadow queries during that pass.
  if(uReflection){
    float nl=sat(dot(n,l));
    vec3 key=vec3(1.,.807,.677)*1.47*keyPower(l);
    vec3 base=vec3(.46,.22,.17);
    vec3 rgb=base*(key*(.12+.88*nl)+vec3(.16,.12,.10));
    rgb*=mix(.16,1.,smoothstep(-5.,19.,P.y));
    rgb*=1.-.56*smoothstep(20.,53.,S.z);
    rgb/=1.+max(rgb-.385,vec3(0.))*.94;
    gl_FragColor=vec4(sqrt(max(rgb,vec3(0.))),1.);
    return;
  }
  float nail=smoothstep(.29,.66,bio.x);
  float edge=sin(nail*PI);
  float vein=bio.y;
  float joint=bio.z;
  float back=bio.w;
  float epidermis=skinNoise(S*.077).r;
  vec3 mottling=skinNoise(S*.218).rgb;
  float marbling=mottling.g;
  float pore=skinNoise(S*1.76).b;
  vec3 grain=skinNoise(S*.83).rgb;
  float fleck=grain.r;
  // Broken folds run across the fingers and fade on the flat of the hand.
  vec4 folds=skinNoise(S*vec3(.135,.25,.64)+mottling*.54);
  float line=abs(folds.g-.5)*2.;
  float crease=folds.a*(1.-smoothstep(.0,.24,line))*smoothstep(.16,.74,joint)*(.38+.62*back);
  float wrinkle=folds.a*(.19+.52*joint+.16*back)*pow(1.-abs(folds.r-.5)*2.,5.);
  float freckle=smoothstep(.74,.91,mottling.b)*smoothstep(.54,.83,epidermis);
  vec3 noise=grain-.5;
  float cords=tendons(S)*back;
  float h=(.234*marbling+.19*epidermis+.095*fleck-.11*wrinkle-.18*crease)*(1.-nail*.88)-.19*edge;
  h+=.38*cords+.33*vein;
  vec3 normal=relief(P,n,h);
  normal=normalize(normal+noise*.148*(1.-nail*.88));
  vec3 H=normalize(v+l);
  float nl=dot(normal,l), nv=sat(dot(normal,v));
  float vis=lightAt(P+n*.86,1.-sat(nl),.9);
  float ambient=occlusion(P,n);
  float finger=smoothstep(80.,142.,-S.z);
  vec3 base=mix(vec3(.399,.182,.135),vec3(.528,.266,.204),epidermis);
  base*=1.+.32*(marbling-.5)+.18*(fleck-.5)+.14*(pore-.5);
  base*=1.-.2*freckle-.16*crease-.11*wrinkle;
  base*=1.-vec3(.046,.18,.198)*joint-vec3(.142,.061,.039)*vein;
  base*=1.+vec3(.052,-.029,-.003)*finger;
  base=mix(base,vec3(.626,.311,.251)*(.94+.12*epidermis),nail);
  base*=1.-.32*edge;

  // The deeper red component responds to a smoother normal and has a
  // wider transition into shadow. Preserve sharp detail on the nail.
  vec3 facing=mix(vec3(dot(n,l)),vec3(nl),mix(vec3(.25,.55,.68),vec3(.88),nail));
  vec3 scatter=mix(vec3(.29,.16,.126),vec3(.105),nail);
  vec3 diffuse=.5*(facing+sqrt(facing*facing+scatter*scatter));
  vec3 key=vec3(1.,.807,.677)*1.47*keyPower(l);
  vec3 rgb=base*diffuse*key*(.056+.944*vis)*(.4+.6*ambient);
  float transWeight=(1.-smoothstep(-.52,.25,dot(n,l)))*(.48+.52*finger)*ambient*(1.-nail);
  if(transWeight>.002){
    rgb+=transmission(P)*vec3(.088,.028,.014)*key*transWeight;
  }

  // The narrow bright band of keys below the fingers, the wooden action
  // behind them and a large cool card facing the player all return light.
  vec3 toKeys=vec3(0.,-max(P.y+3.,8.),clamp(P.z,-112.,-29.)-P.z);
  float bounce=fall(length(toKeys)*.0104)*sat(.34+.66*dot(normal,normalize(toKeys)));
  float action=sat(.24+.76*dot(normal,vec3(0.,.33,-.944)));
  vec3 card=normalize(vec3(-sign(l.x)*.6,.72,.46));
  float fill=sat(.33+.67*dot(normal,card));
  vec3 indirect=vec3(.014,.011,.013)+vec3(.073,.084,.099)*fill*fill;
  indirect+=vec3(.129,.081,.056)*action+vec3(.233,.173,.144)*bounce;
  rgb+=base*indirect*ambient;

  // Broad oil sheen with a narrower reflection from the nail plate.
  float rough=mix(.318+.108*marbling+.04*joint,.207+.052*fleck,nail);
  float rim=pow(1.-nv,3.);
  float spec=highlight(normal,H,rough)*mix(.041,.057,nail);
  rgb+=spec*sat(nl+.03)*vis*key*(1.+1.7*rim);
  rgb+=highlight(normal,normalize(v+card),rough+.13)*vec3(.004,.005,.006)*fill*ambient;
  rgb+=rim*(.012+.069*vis)*sat(nl+.25)*key;
  rgb*=mix(.16,1.,smoothstep(-5.,19.,P.y));
  rgb*=1.-.56*smoothstep(20.,53.,S.z);
  rgb/=1.+max(rgb-.385,vec3(0.))*.94;
  gl_FragColor=vec4(sqrt(max(rgb,vec3(0.))),1.);
}
`

export const clothFragment =
  actorLight +
  /* glsl */ `
uniform float uShade,uCuff;
varying vec3 cloth;
float seam(float p){
  return 1.-smoothstep(.19,.47+fwidth(p)*.54,abs(p));
}
void main(){
  if(uShadowPass){gl_FragColor=vec4(gl_FragCoord.z,1.,0.,1.);return;}
  vec3 n=normalize(N);
  vec3 v=normalize(cameraPosition-P);
  vec3 l=normalize(uKeyLight-P);
  float glow=pow(sat(1.-abs(dot(n,v))),3.);
  float d=sat(dot(n,l));
  if(uReflection){
    vec3 col=vec3(.022,.025,.032)+vec3(.11,.115,.13)*d+vec3(.15,.13,.11)*glow*d;
    gl_FragColor=vec4(col*uShade,1.);
    return;
  }
  // Cylindrical coordinates stay on the fabric as the sleeve bends.
  bool cuff=abs(uCuff)>.5;
  vec3 weave=cloth*(cuff?vec3(44.,38.,60.):vec3(55.,52.,624.));
  float fiber=grid(weave*1.65);
  float twill=weave.z*5.83+weave.x*1.9+weave.y*2.5;
  float thread=sin(twill+grid(weave*.24))*(1.-smoothstep(1.1,4.6,fwidth(twill)));
  float vis=lightAt(P+n*1.2,1.-d,.86);
  // The second lamp for the body is on the same side as the key.
  float turn=sign(uKeyLight.x);
  float edge=sat(dot(n,normalize(vec3(.81*turn,.46,-.09))));
  vec3 col=vec3(.018,.021,.028)+vec3(.12,.126,.142)*d*vis;
  col+=vec3(.2,.17,.15)*glow*(.22*edge+.78*d*vis);
  // The cool return from the camera side shows the folds of the cloth.
  float fill=sat(dot(n,normalize(vec3(-.35*turn,.55,.76)))*.7+.3);
  col+=vec3(.032,.035,.041)*fill*fill;
  col+=pow(edge,4.)*vec3(.039,.03,.027);
  vec3 side=normalize(vec3(547.*turn,633.,552.)-P);
  float key=sat(dot(n,side));
  float broad=sat(dot(n,normalize(vec3(.3,.93,.15))));
  float shoulder=smoothstep(93.,328.,P.y);
  float lower=smoothstep(-318.,-165.,P.y)*(1.-smoothstep(-129.,0.,P.y));
  col+=vec3(.078,.092,.105)*key*key*(.24+.78*shoulder+.52*lower);
  col+=vec3(.138,.147,.155)*key*glow*shoulder;
  col+=vec3(.028,.026,.023)*broad*(.34+.66*shoulder);
  col+=vec3(.035,.039,.041)*lower*max(0.,n.y);
  col*=.66+.49*fiber+.21*grid(weave*.159)+thread*.102;
  if(cuff){
    float along=weave.z;
    float around=atan(cloth.y,cloth.x*uCuff)*42.;
    float hem=min(along,60.-along);
    float stitch=max(seam(hem-4.4),seam(around-18.2));
    float threadLight=.56+.44*sin((around+along)*2.47);
    float underButton=length(vec2(around-12.56,along-30.));
    col*=.47+.53*smoothstep(.5,3.,hem);
    col*=1.-.42*seam(around-21.1)-.26*stitch;
    col+=vec3(.072,.079,.088)*threadLight*stitch*(.37+key);
    col*=.31+.69*smoothstep(4.1,7.5,underButton);
  }else{
    col*=.25+.75*smoothstep(17.,35.,weave.z);
  }
  gl_FragColor=vec4(col*uShade,1.);
}
`

export const buttonFragment =
  actorLight +
  /* glsl */ `
void main(){
  if(uShadowPass){gl_FragColor=vec4(gl_FragCoord.z,1.,0.,1.);return;}
  vec3 n=normalize(N),v=normalize(cameraPosition-P),l=normalize(uKeyLight-P);
  vec3 card=normalize(vec3(-sign(l.x)*.52,.68,.49));
  float nl=sat(dot(n,l));
  float shine=highlight(n,normalize(l+v),.28)*nl*lightAt(P+n*.59,1.-nl,.78);
  float room=highlight(n,normalize(card+v),.32);
  vec3 c=vec3(.056,.055,.057)*(.77+nl)+vec3(.22,.19,.16)*shine+vec3(.064,.07,.08)*room;
  vec2 xy=abs(S.xz);
  float hole=length(xy-1.29);
  c*=.22+.78*smoothstep(.39,.69,hole);
  float stitch=(1.-smoothstep(.09,.34,abs(xy.x-1.29)))*(1.-smoothstep(1.,1.46,xy.y));
  gl_FragColor=vec4(mix(c,vec3(.098,.09,.082),stitch),1.);
}
`
