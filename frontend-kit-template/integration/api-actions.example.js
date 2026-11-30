/**
 * Generic API action handlers for a host application's EXISTING API client.
 *
 * The model never chooses a URL, HTTP method, header or credential. Each action
 * maps to one fixed method on the host application's trusted API client. The
 * client owns authentication, CSRF protection, validation, retries and errors.
 */
export const workspaceApiActions = [
  {
    id:'api.records.get',
    description:'Retrieve a record from the connected workspace API by its record ID. Ask for the ID if it is missing.',
    requiresConfirmation:false,
    parameters:{recordId:{type:'string',minLength:3,maxLength:32}},
    resultFields:['recordId','recordType','name','status','owner','priority']
  },
  {
    id:'api.tickets.create',
    description:'Create a ticket through the connected workspace API after the user reviews and confirms its title and priority.',
    requiresConfirmation:true,
    parameters:{
      title:{type:'string',minLength:3,maxLength:120},
      priority:{type:'string',enum:['low','normal','high']},
      details:{type:'string',maxLength:300,required:false}
    },
    resultFields:['ticketId','title','priority','status']
  },
  {
    id:'api.tickets.update',
    description:'Update a ticket status through the connected workspace API after the user confirms the ticket ID and new status.',
    requiresConfirmation:true,
    parameters:{
      ticketId:{type:'string',minLength:5,maxLength:32},
      status:{type:'string',enum:['open','in_progress','resolved']}
    },
    resultFields:['ticketId','status']
  },
  {
    id:'api.records.archive',
    description:'Archive a record through the connected workspace API after the user explicitly confirms its record ID.',
    requiresConfirmation:true,
    parameters:{recordId:{type:'string',minLength:3,maxLength:32}},
    resultFields:['recordId','status']
  }
];

const publicFields = (value, allowed) => Object.fromEntries(
  allowed.filter(key => ['string','number','boolean'].includes(typeof value?.[key]))
    .map(key => [key,value[key]])
);

export function workspaceApiHandlers(api) {
  if (!api || typeof api !== 'object') throw new TypeError('Pass the host application API client.');
  return {
    'api.records.get':async ({recordId},{signal}) => {
      const result = await api.getRecord(recordId,{signal});
      if (!result?.ok || !result.record) return {ok:false,code:'record_lookup_failed',message:'The record could not be retrieved.'};
      return {ok:true,data:publicFields(result.record,['recordId','recordType','name','status','owner','priority']),message:'Record retrieved.'};
    },
    'api.tickets.create':async ({title,priority,details},{idempotencyKey,signal}) => {
      const result = await api.createTicket({title,priority,...(details ? {details} : {})},{idempotencyKey,signal});
      if (!result?.ok || !result.ticket) return {ok:false,code:'ticket_create_failed',message:'The ticket could not be created.'};
      return {ok:true,data:publicFields(result.ticket,['ticketId','title','priority','status']),message:'Ticket created.'};
    },
    'api.tickets.update':async ({ticketId,status},{idempotencyKey,signal}) => {
      const result = await api.updateTicket(ticketId,{status},{idempotencyKey,signal});
      if (!result?.ok || !result.ticket) return {ok:false,code:'ticket_update_failed',message:'The ticket could not be updated.'};
      return {ok:true,data:publicFields(result.ticket,['ticketId','status']),message:'Ticket updated.'};
    },
    'api.records.archive':async ({recordId},{idempotencyKey,signal}) => {
      const result = await api.archiveRecord(recordId,{idempotencyKey,signal});
      if (!result?.ok || !result.record) return {ok:false,code:'record_archive_failed',message:'The record could not be archived.'};
      return {ok:true,data:publicFields(result.record,['recordId','status']),message:'Record archived.'};
    }
  };
}
