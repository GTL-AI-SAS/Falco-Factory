# Example Workspace — reference knowledge

This is a fictional, industry-neutral workspace used to demonstrate Falco. All records and people below are synthetic.

## Workspace
- Name: Example Workspace
- Purpose: Demonstrate an assistant connected to an organization's knowledge and application API.
- Support channel: support@example.invalid
- Service hours: Monday–Friday, 09:00–17:00 UTC

## Sample records
- Contact `REC-1001`: Alex Morgan · active · Customer Success
- Project `PRJ-204`: Workspace rollout · in progress · Jordan Lee
- Ticket `TKT-3001`: API integration issue · open · normal priority

## API behavior
- Use `api.records.get` to retrieve a current record by its ID.
- Use `api.tickets.create` to submit a new ticket after the user reviews and confirms the details.
- Use `api.tickets.update` to change a ticket status after confirmation.
- Use `api.records.archive` to archive a record after explicit confirmation. The example API marks it archived; it does not permanently delete data.
- API results are authoritative for current status. This document is only background context, not a live database.
