export const verticals = {
  support: {
    name: 'Customer support', sections: [
      { title: 'Support scope', type: 'faq', text: 'Describe the products, services, supported users and issues this assistant can help with.' },
      { title: 'Escalation paths', type: 'faq', text: 'Add verified support channels, service hours and escalation contacts.' },
      { title: 'Response boundaries', type: 'instructions', text: 'Use verified information, ask clarifying questions and never promise a resolution before the connected system confirms it.' }
    ]
  },
  operations: {
    name: 'Project operations', sections: [
      { title: 'Projects and workflows', type: 'faq', text: 'Add project names, owners, current milestones, workflow definitions and relevant links.' },
      { title: 'Roles and responsibilities', type: 'faq', text: 'Describe teams, ownership boundaries, approval paths and points of contact.' },
      { title: 'Change management', type: 'instructions', text: 'Distinguish current state from proposals. Require confirmation before creating, updating or archiving records through connected APIs.' }
    ]
  },
  knowledge: {
    name: 'Knowledge assistant', sections: [
      { title: 'Reference material', type: 'faq', text: 'Add source documents, policies, terminology, product information and verified reference links.' },
      { title: 'Common questions', type: 'faq', text: 'Add recurring questions and concise answers supported by the source material.' },
      { title: 'Source discipline', type: 'instructions', text: 'Prefer the supplied sources, identify uncertainty, cite the relevant document when possible and do not invent missing facts.' }
    ]
  }
};
