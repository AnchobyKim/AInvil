// Explicit M07 entry points. Importing these modules does not activate a plugin.
import {createTaskContract,runModelLed} from './model-led.mjs';
import {contextProvider,provideStage,packState,unpackState} from './phase3-context.mjs';
import {createHostAdapter} from './phase3-host.mjs';
import {getIntegratedContractSupport,executionFingerprint as hash} from './execution-contract.mjs';
const stop=(reason,details={})=>({status:'Held',reason,executionStatus:'NotRun',...details});

import {preparePlanningSession,prepareRuntime,guardPlanningTransport} from './phase4-session.mjs';
async function initial(request,signal,session,sessionMode,specialistOptions,readOnly){

  const {implementationFingerprint}=await getIntegratedContractSupport();
  if(request.implementationFingerprint!==undefined && request.implementationFingerprint!==implementationFingerprint)
    return {stop:stop('ImplementationChanged')};
  const contract=createTaskContract({...request,implementationFingerprint});
  const {projectId,instanceId,revision}=contract;
  const identity={projectId,instanceId,revision,implementationFingerprint};
  if(session!==undefined){
    if(readOnly&&contract.tools.some(t=>t!=='inspect'))return {stop:stop('ReadOnlyRelay')};
    const ctx=await preparePlanningSession({contract,signal,delivery:session,mode:sessionMode,specialistOptions});
    if(!ctx.ok)return {stop:stop(ctx.status,{ledger:ctx.ledger})};
    return {contract,identity,ctx};
  }
  const ctx=contextProvider({contract,step:{stage:'planning',id:'planner',knowledge:[]},signal});
  if(ctx.status!=='Ready' || ctx.packets.length!==1 || contract.obligations.requiredPreparation.length)
    return {stop:stop(ctx.status!=='Ready'?ctx.status:'NeedsSpecialistPacket',{ledger:ctx.ledger})};
  return {contract,identity,ctx};
}

// Input is a previously authorized relay, never a general-purpose tool runner.
// A response echo correlates one plan; does not attest host/model identity or delivery.
export async function proposeOnly({request,transport,maxPlans=1,signal,session,sessionMode,specialistOptions}={}){
  if(session!==undefined&&(!session||transport!==session||typeof transport.plan!=='function'))return stop('HostBindingRequired');
  const setup=await initial(request,signal,session,sessionMode,specialistOptions,true);if(setup.stop)return setup.stop;
  const {contract,identity,ctx}=setup;
  if(contract.tools.some(t=>t!=='inspect'))return stop('ReadOnlyRelay');
  const adapter=createHostAdapter({identity,transport:session===undefined?transport:guardPlanningTransport(ctx,transport),tools:['inspect'],maxPlans});
  const result=await runModelLed({contract,adapter,planOnly:true,packets:ctx.packets,signal});
  return {...result,events:adapter.observations(),ledger:ctx.ledger,authorized:false,completed:false,executionStatus:'NotRun'};
}

// Bounded in-process synthetic example only. Transport, receipts, store, verifier
// and operation callbacks belong to the trusted harness, never the proposed plan.
export async function runOfflineCandidate({request,transport,delivery,store,storageMode='A0',fixture,signal,specialistOptions,session,sessionMode}={}){
  if(session!==undefined&&(!session||transport!==session||typeof transport.plan!=='function'))return stop('HostBindingRequired');
  const setup=await initial(request,signal,session,sessionMode,specialistOptions,false);if(setup.stop)return setup.stop;
  const {contract,identity,ctx}=setup;
  const ledgers=[],acks=new Map();
  const channel=delivery && {
    async send(p,s){
      const key=hash([p.id,p.sha256,s]);
      if(acks.has(key))return acks.get(key);
      return delivery.send(p,s);
    },
    async verify(receipt,p,s){
      if(await delivery.verify(receipt,p,s)!==true)return false;
      acks.set(hash([p.id,p.sha256,s]),structuredClone(receipt));
      return true;
    }
  };
  const adapter=createHostAdapter({identity,transport:session===undefined?transport:guardPlanningTransport(ctx,transport),tools:contract.tools,maxPlans:Math.min(3,contract.budget.maxPlans),
    prepare:async args=>{
      const result=session===undefined?await provideStage({...args,transport:channel,specialistOptions}):await prepareRuntime({...args,channel:session,mode:sessionMode,specialistOptions});
      ledgers.push(result.ledger);
      return result;
    },authorize:fixture?.authorize,execute:fixture?.execute,verify:fixture?.verify});
  const outcome=await runModelLed({contract,adapter:{...adapter,assess:fixture?.assess},packets:ctx.packets,store,
    codec:{packState,unpackState},storageMode,signal});
  return {...outcome,events:adapter.observations(),plannerLedger:ctx.ledger,ledgers,productionVerified:false};
}
