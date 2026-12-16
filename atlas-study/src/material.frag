#version 300 es
precision highp float;
uniform float diameter;
uniform float core;
flat in vec4 color;
out vec4 pixel;
void main(){
  float r=length(gl_PointCoord-.5)*(diameter+2.)*2./diameter;
  if(r>=1.)discard;
  // Only this dot's opacity changes. No neighbour or second pigment is sampled.
  pixel=vec4(color.rgb,color.a*(1.-smoothstep(core,1.,r)));
}
