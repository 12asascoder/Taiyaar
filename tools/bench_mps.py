import torch, time, torch.nn as nn
dev='mps'
def mm(dtype,n=4096,it=20):
    a=torch.randn(n,n,device=dev,dtype=dtype);b=torch.randn(n,n,device=dev,dtype=dtype)
    for _ in range(3): a@b
    torch.mps.synchronize();t=time.time()
    for _ in range(it): a@b
    torch.mps.synchronize();return 2*n**3*it/(time.time()-t)/1e12
print('matmul fp32 TFLOPS',round(mm(torch.float32),2))
print('matmul fp16 TFLOPS',round(mm(torch.float16),2))
# tiny GPT training step throughput: d=512, L=8, seq 256, batch 32
torch.manual_seed(0)
d,L,V,T,B=512,8,8192,256,32
layer=nn.TransformerEncoderLayer(d,8,4*d,batch_first=True,norm_first=True,dropout=0.0)
m=nn.Sequential(nn.Embedding(V,d),nn.TransformerEncoder(layer,L),nn.Linear(d,V)).to(dev)
P=sum(p.numel() for p in m.parameters())
opt=torch.optim.AdamW(m.parameters(),3e-4)
mask=nn.Transformer.generate_square_subsequent_mask(T,device=dev)
x=torch.randint(0,V,(B,T),device=dev)
def step():
    h=m[0](x);h=m[1](h,mask=mask,is_causal=True);loss=nn.functional.cross_entropy(m[2](h).view(-1,V),x.view(-1))
    opt.zero_grad();loss.backward();opt.step()
for _ in range(3): step()
torch.mps.synchronize();t=time.time();n=10
for _ in range(n): step()
torch.mps.synchronize();dt=(time.time()-t)/n
tok=B*T/dt
print('params',P,'tokens/s',int(tok),'effective TFLOPS (6ND)',round(6*P*tok/1e12,2))
