# AllergenTrace

Allergen change control for food manufacturers, built on Atlassian Forge for Jira.

When a food plant swaps an ingredient or a supplier, someone has to work out which finished products now carry a new allergen, which market labels must change, and which shared production lines now need a cleaning review. AllergenTrace does the tracing inside the Jira work item where the change is requested, turns the result into review tasks for the right people, and keeps the panel's approval step locked until those tasks are done and the supplier review outcome is recorded.

## What it does

- **Allergen impact panel on any Jira work item.** Pick the ingredient, enter the new supplier and what the new specification contains or may contain. AllergenTrace walks the recipe graph (ingredients, nested intermediates, finished products) and reports:
  - **Mandatory label updates** per market. The allergen is now an ingredient, it is on that market's legal list (US 9, EU 14, UK 14) and the label does not declare it.
  - **Supplier cross-contact reviews.** The supplier says the ingredient may contain an allergen. Risk assessment and supplier verification, with precautionary labelling shown as voluntary.
  - **Shared-line cross-contact reviews.** A new allergen enters a production line whose verified cleaning scope does not cover it, so other products on that line are at risk.
  - The ingredient path for every finding, for example `Semi-sweet chocolate chips (Brightmoor Cocoa Works) → Chocolate chunk dough → Double Chocolate Cookie`.
- **Review tasks with owners.** One click creates sub-tasks per product label, per production line and per supplier, assigned to the label, line and QA owners set on the project page. Owners that are not set default to the person creating the tasks.
- **Supplier review outcome.** Before approval, QA records what the supplier review decided for each cross-contact allergen: Add "may contain" to the affected labels, or No statement needed. The decision is kept with the change.
- **Approval gate.** The panel's **Approve and apply** step stays locked while any review task is open or a supplier review outcome is missing. When it runs, AllergenTrace re-checks the change against current master data, records the new specification, updates label declarations, precautionary statements and line cleaning scope, comments on the work item and, if the workflow has a transition to a Done-category status, moves it there.
- **Optional Jira workflow validator.** Add the **AllergenTrace review gate** rule to your Done transitions and Jira itself refuses to move the change work item to Done, even from the board, until the change is approved in the panel.
- **Project page.** A products-by-allergens matrix with per-market label status, ingredient, label and line editing, a change log and assignee settings.
- **Import from a spreadsheet.** Paste ingredients, recipes, labels and lines copied from Excel or Sheets. **Check data** reports problems by table and row (unknown market or line, a component that is neither an ingredient nor a recipe, recipe cycles) before **Replace current data** is allowed. **Start from current data** fills the boxes as a template.
- **Supplier cross-contact decisions on the project page.** For findings that exist outside a change (for example after an import), record Add "may contain" (adds the precautionary statement to every market label) or No statement needed. The finding closes and reopens only if that ingredient's supplier changes.
- **Rovo agent "Allergen Analyst".** Answers questions such as "where is rolled oats used?" or "what if our whey supplier's spec contains soy?" through Forge actions that run the same engine, and can raise a change request: it simulates first, asks for confirmation, then creates the Jira work item with the assessment attached. Five actions: simulate-ingredient-change, product-allergen-profile, ingredient-where-used, open-allergen-findings (with a market, kind or product filter) and create-change-request.

## How it is built

- Forge modules: `jira:issuePanel`, `jira:projectPage`, `jira:workflowValidator` (Jira expression on the change's issue property), `rovo:agent`, `action` (x5, one with the CREATE verb), Forge KVS storage, Jira issue properties for change state.
- UI Kit (native rendering). The app calls no services outside Atlassian, so data stays in Jira and Forge storage.
- A deterministic engine in `src/engine` (recipe graph resolution with cycle detection, per-market label diff, supplier and line cross-contact rules, change simulation, task grouping). Covered by unit tests in `test/`.

## Try it (for judges)

1. Install the app on a Jira site where you are a site admin, using the installation link in the Devpost submission. Rovo must be active on the site for step 8.
2. Open a company-managed Jira project and choose **AllergenTrace** in the project navigation (it may sit under **More**). Click **Load sample factory**. This loads a fictional bakery with 23 ingredients, 11 products, 3 lines and US/EU/UK labels. Optional: in **Settings**, pick label, line and QA owners. If you skip this, review tasks are assigned to you.
3. Create a work item in the same project, for example "Switch chocolate chip supplier". Open it, click the **Apps** button under the title and choose **Allergen impact**.
4. Click the sample change **Switch chocolate chip supplier to Brightmoor Cocoa Works**, then **Calculate impact**. You should see soy label updates for four products in their markets, a sesame supplier review, and soy cross-contact reviews on Lines 1 and 2.
5. Click **Create 7 review tasks**. The panel shows "Approval blocked: 7 of 7 review tasks open". Move the sub-tasks to Done, click **Refresh status**, record the sesame outcome under **Supplier review outcome**, then click **Approve and apply**. Open the project page again: the matrix now has a Soy column.
6. Try your own change on a new work item. The sample buttons only prefill the form. For example pick **Rolled oats**, supplier "Any Mill", contains **Wheat** and **Other gluten cereals**, may contain **Milk**, then **Calculate impact**. You should see wheat label updates for Chocolate Granola Bites (US, EU), Honey Oat Granola (US, EU, UK) and Peanut Protein Bar (US), and a milk supplier review for Honey Oat Granola only, because the other two already contain milk.
7. Optional hard gate: in the project's workflow, open a transition into Done, add the rule **AllergenTrace review gate** (Validate details) and update the workflow. A change work item that is not yet approved can then no longer be moved to Done, even from the board. Jira shows "AllergenTrace: this ingredient change is not approved yet. Finish its review tasks, then use Approve and apply in the Allergen impact panel."
8. Import: on the project page open **Import** and click **Start from current data**. In the Labels table, type a market the app does not know and click **Check data**: the problem is listed with its table and row, and **Replace current data** stays disabled. Put the market back, remove Soy from one product's label instead, check again and click **Replace current data**. The overview now shows that label gap. Click **Load sample factory** in **Settings** to return to the sample.
9. Rovo: open Rovo chat, choose **Allergen Analyst** (Browse agents if it is not listed) and ask "Where is rolled oats used, and on which lines?". Then ask "Raise a change request in project <your project key>: our rolled oats will come from Any Mill, the spec contains oats and wheat flakes, and the mill also handles milk powder." The agent shows the impact, asks you to confirm, and creates the work item; open its Allergen impact panel to create the review tasks.

The sample company, suppliers and products are fictional. Findings are review prompts for a QA team, not legal advice.

## Development

```bash
npm install
npm test            # engine unit tests
forge deploy
forge install
```

Built and deployed with Node 24 and Forge CLI 16.0.0 (`.nvmrc`).

## License

MIT. See [LICENSE](LICENSE). Privacy: [PRIVACY.md](PRIVACY.md). Terms: [TERMS.md](TERMS.md).
