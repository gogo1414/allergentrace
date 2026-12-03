# AllergenTrace

Allergen change control for food manufacturers, built on Atlassian Forge for Jira.

When a food plant swaps an ingredient or a supplier, someone has to work out which finished products now carry a new allergen, which market labels must change, and which shared production lines now need a cleaning review. Today that usually means searching spreadsheets. AllergenTrace does the tracing inside the Jira work item where the change is requested, turns the result into review tasks for the right people, and blocks approval until those tasks are done.

## What it does

- **Allergen impact panel on any Jira work item.** Pick the ingredient, enter the new supplier and what the new specification contains or may contain. AllergenTrace walks the recipe graph (ingredients, nested intermediates, finished products) and reports:
  - **Mandatory label updates** per market. The allergen is now an ingredient, it is on that market's legal list (US 9, EU 14, UK 14) and the label does not declare it.
  - **Supplier cross-contact reviews.** The supplier says the ingredient may contain an allergen. Risk assessment and supplier verification, with precautionary labelling shown as voluntary.
  - **Shared-line cross-contact reviews.** A new allergen enters a production line whose verified cleaning scope does not cover it, so other products on that line are at risk.
  - The ingredient path for every finding, for example `Semi-sweet chocolate chips (Brightmoor Cocoa Works) → Chocolate chunk dough → Double Chocolate Cookie`.
- **Review tasks with owners.** One click creates sub-tasks per product label, per production line and per supplier, assigned to the label, line and QA owners set on the project page. Owners that are not set default to the person creating the tasks.
- **Approval gate.** The panel's **Approve and apply** step stays locked while any review task is open. When it runs, AllergenTrace re-checks the change against current master data, records the new specification, updates label declarations and line cleaning scope, comments on the work item and, if the workflow has a transition to a Done-category status, moves it there.
- **Optional Jira workflow validator.** Add the **AllergenTrace review gate** rule to your Done transitions and Jira itself refuses to move the change work item to Done while its allergen reviews are unfinished, even from the board.
- **Project page.** A products-by-allergens matrix with per-market label status, ingredient, label and line editing, a change log and assignee settings.
- **Rovo agent "Allergen Analyst".** Answers questions such as "where is rolled oats used?" or "what if our whey supplier's spec contains soy?" by calling four Forge actions that run the same engine. Other agents can call these actions as tools.

## How it is built

- Forge modules: `jira:issuePanel`, `jira:projectPage`, `jira:workflowValidator` (Jira expression on the change's issue property), `rovo:agent`, `action` (x4), Forge KVS storage, Jira issue properties for change state.
- UI Kit (native rendering), no external services, no data leaves Atlassian.
- A deterministic engine in `src/engine` (recipe graph resolution with cycle detection, per-market label diff, supplier and line cross-contact rules, change simulation, task grouping). Covered by unit tests in `test/`.

## Try it (for judges)

1. Install the app on a Jira site where you are a site admin, using the installation link in the Devpost submission. Rovo must be active on the site for step 8.
2. Open a company-managed Jira project and choose **AllergenTrace** in the project navigation (it may sit under **More**). Click **Load sample factory**. This loads a fictional bakery with 23 ingredients, 11 products, 3 lines and US/EU/UK labels. Optional: in **Settings**, pick label, line and QA owners. If you skip this, review tasks are assigned to you.
3. Create a work item in the same project, for example "Switch chocolate chip supplier". Open it, click the **Apps** button under the title and choose **Allergen impact**.
4. Click the sample change **Switch chocolate chip supplier to Brightmoor Cocoa Works**, then **Calculate impact**. You should see soy label updates for four products in their markets, a sesame supplier review, and soy cross-contact reviews on Lines 1 and 2.
5. Click **Create 7 review tasks**. The panel shows "Approval blocked: 7 of 7 review tasks open". Move the sub-tasks to Done, click **Refresh status**, then **Approve and apply**. Open the project page again: the matrix now has a Soy column.
6. Try your own change on a new work item. The sample buttons only prefill the form. For example pick **Rolled oats**, supplier "Any Mill", contains **Wheat** and **Other gluten cereals**, may contain **Milk**, then **Calculate impact**. You should see wheat label updates for Chocolate Granola Bites (US, EU), Honey Oat Granola (US, EU, UK) and Peanut Protein Bar (US), and a milk supplier review for Honey Oat Granola only, because the other two already contain milk.
7. Optional hard gate: in the project's workflow, open a transition into Done, add the rule **AllergenTrace review gate** (Validate details) and update the workflow. A change work item with open allergen reviews can then no longer be moved to Done, even from the board.
8. Rovo: open Rovo chat, choose **Allergen Analyst** (Browse agents if it is not listed) and ask "Where is rolled oats used, and on which lines?" or "What would change if our whey protein supplier's spec contained milk and soy and may contain peanuts?".

The sample company, suppliers and products are fictional. Findings are review prompts for a QA team, not legal advice.

## Development

```bash
npm install
npm test            # engine unit tests
forge deploy
forge install
```

Node 22.23.4+ or 24.x and Forge CLI 16+.

## License

MIT. See [LICENSE](LICENSE). Privacy: [PRIVACY.md](PRIVACY.md). Terms: [TERMS.md](TERMS.md).
