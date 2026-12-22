export const chatKey='v-studio:chat:1';
export type ChatMessage={role:'user'|'assistant';content:string;model?:string;incomplete?:boolean};
export type Conversation={id:string;title:string;context:string;messages:ChatMessage[];updated:string;model:string};
export type ChatState={schema:1;conversations:Conversation[];selected:string};
export type ChatTransfer={title:string;context:string};
export const MAX_CONVERSATIONS=30,MAX_MESSAGES=100;
export const newConversation=(title='Nouvelle discussion',context=''):Conversation=>({id:crypto.randomUUID(),title:title.slice(0,120),context:context.slice(0,6000),updated:new Date().toISOString(),messages:[],model:''});
export const newChatState=():ChatState=>{const c=newConversation();return {schema:1,conversations:[c],selected:c.id};};
export function parseChatState(value:unknown):ChatState{
 if(!value||typeof value!=='object')throw Error('Historique illisible.');
 const d=value as ChatState;
 if(d.schema!==1||!Array.isArray(d.conversations)||!d.conversations.length||d.conversations.length>MAX_CONVERSATIONS)throw Error('Historique illisible.');
 const ids=new Set<string>();
 const conversations=d.conversations.map(c=>{
  if(!c||typeof c.id!=='string'||c.id.length>120||ids.has(c.id)||typeof c.title!=='string'||c.title.length>120||typeof c.context!=='string'||c.context.length>6000||typeof c.updated!=='string'||typeof c.model!=='string'||c.model.length>160||!Array.isArray(c.messages)||c.messages.length>MAX_MESSAGES)throw Error('Historique illisible.');
  ids.add(c.id);
  const messages=c.messages.map((m,i)=>{
   if(!m||m.role!==(i%2===0?'user':'assistant')||typeof m.content!=='string'||!m.content.trim()||m.content.length>18000||m.model!==undefined&&typeof m.model!=='string'||m.incomplete!==undefined&&typeof m.incomplete!=='boolean')throw Error('Historique illisible.');
   return {role:m.role,content:m.content,model:m.model,incomplete:m.incomplete};
  });
  return {id:c.id,title:c.title,context:c.context,updated:c.updated,model:c.model,messages};
 });
 return {schema:1,conversations,selected:ids.has(d.selected)?d.selected:conversations[0].id};
}
export function historyWindow(messages:ChatMessage[],maxChars=17500):{role:ChatMessage['role'];content:string}[]{
 if(!messages.length||messages[messages.length-1].role!=='user')throw Error('Ajoute une question avant d’envoyer.');
 const last=messages[messages.length-1];if(last.content.length>maxChars)throw Error('Question trop longue.');
 const output=[last];let count=last.content.length;
 for(let i=messages.length-3;i>=0&&output.length<25;i-=2){
  const pair=messages.slice(i,i+2);const size=pair.reduce((n,m)=>n+m.content.length,0);
  if(count+size>maxChars)break;
  output.unshift(...pair);count+=size;
 }
 return output.map(m=>({role:m.role,content:m.content}));
}
