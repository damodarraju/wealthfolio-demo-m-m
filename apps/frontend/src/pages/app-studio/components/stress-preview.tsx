import {
  AmountDisplay,
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@wealthfolio/ui";
import { useId, useMemo } from "react";

import type { Holding } from "@/lib/types";
import type { StudioAppDefinition } from "../lib/definition-schema";
import { runEquityShock } from "../lib/stress-calc";

interface StressPreviewProps {
  definition: StudioAppDefinition;
  holdings: Holding[];
  /** Portfolio/account scope name, shown with the title and in the empty state. */
  scopeName: string;
  /**
   * Show the definition's title and scope above the controls. Off on a saved
   * tool's page, where the page header already carries both.
   */
  showTitle?: boolean;
  /**
   * Live slider value. Kept outside the definition so a refinement (view
   * change) preserves the analyst's current scenario.
   */
  shockPercent: number;
  onShockChange: (percent: number) => void;
}

/**
 * Renders a validated app definition against real holdings. Interaction is
 * fully local: moving the slider recomputes the deterministic calculation and
 * never calls the model.
 */
export function StressPreview({
  definition,
  holdings,
  scopeName,
  showTitle = true,
  shockPercent,
  onShockChange,
}: StressPreviewProps) {
  const sliderId = useId();
  const { control, views } = definition;
  const result = useMemo(() => runEquityShock(holdings, shockPercent), [holdings, shockPercent]);
  const currency = result.baseCurrency;
  const showBreakdown = views.some((view) => view.kind === "holdingsBreakdown");
  const showSummary = views.some((view) => view.kind === "summary");

  if (holdings.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{showTitle ? definition.title : "No holdings to stress"}</CardTitle>
          <CardDescription>
            No holdings found for “{scopeName}”. Add accounts and activities (or run the demo seed
            script) so the scenario has holdings to stress.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <Card data-testid="stress-preview">
      {showTitle && (
        <CardHeader>
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle>{definition.title}</CardTitle>
            <Badge variant="secondary">{scopeName}</Badge>
          </div>
        </CardHeader>
      )}
      <CardContent className={showTitle ? "space-y-6" : "space-y-6 pt-6"}>
        <div>
          <div className="flex items-baseline justify-between gap-3">
            <label htmlFor={sliderId} className="text-sm font-medium">
              Equity market decline
            </label>
            <span className="text-sm font-semibold tabular-nums" data-testid="shock-value">
              {shockPercent}%
            </span>
          </div>
          <input
            id={sliderId}
            data-testid="shock-slider"
            type="range"
            min={control.minPercent}
            max={control.maxPercent}
            step={control.stepPercent}
            value={shockPercent}
            onChange={(event) => onShockChange(Number(event.target.value))}
            className="accent-primary mt-2 w-full"
          />
          <div
            className="text-muted-foreground flex justify-between text-xs tabular-nums"
            data-testid="shock-range"
          >
            <span>{control.minPercent}%</span>
            <span>{control.maxPercent}%</span>
          </div>
          <p className="text-muted-foreground mt-2 text-sm">Applies to equity holdings only.</p>
        </div>

        {showSummary && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <SummaryTile label="Current portfolio value">
              <AmountDisplay value={result.totalCurrentValue} currency={currency} />
            </SummaryTile>
            <SummaryTile label="Estimated loss" testId="estimated-loss">
              <AmountDisplay value={result.estimatedLoss} currency={currency} />
            </SummaryTile>
            <SummaryTile label="Projected portfolio value" testId="projected-value">
              <AmountDisplay value={result.projectedValue} currency={currency} />
            </SummaryTile>
          </div>
        )}

        {showBreakdown && (
          <Table data-testid="holdings-breakdown">
            <TableHeader>
              <TableRow>
                <TableHead>Holding</TableHead>
                <TableHead className="text-end">Current value</TableHead>
                <TableHead className="text-end">Estimated change</TableHead>
                <TableHead className="text-end">Projected value</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {result.holdings.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>
                    <span className="font-medium">{row.label}</span>
                    {row.name && row.name !== row.label && (
                      <span className="text-muted-foreground ms-2 text-xs">{row.name}</span>
                    )}
                    {!row.isEquity && (
                      <Badge variant="outline" className="ms-2">
                        not shocked
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-end tabular-nums">
                    <AmountDisplay value={row.currentValue} currency={currency} />
                  </TableCell>
                  <TableCell className="text-end tabular-nums">
                    <AmountDisplay value={row.estimatedChange} currency={currency} colorFormat />
                  </TableCell>
                  <TableCell className="text-end tabular-nums">
                    <AmountDisplay value={row.projectedValue} currency={currency} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

function SummaryTile({
  label,
  testId,
  children,
}: {
  label: string;
  testId?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="bg-muted/50 rounded-lg border p-4" data-testid={testId}>
      <div className="text-muted-foreground text-xs font-medium">{label}</div>
      <div className="mt-1 text-xl font-semibold tabular-nums">{children}</div>
    </div>
  );
}
