// Grammar of the Paperflow metamodel: the kinds of object a study holds and the references between them.
// `scripts/metamodel.ts` parses `study.pfm` with it and writes `src/generated/metamodel.ts`.
grammar PaperflowMetamodel

entry Metamodel:
    kinds+=Kind*;

Kind:
    'kind' name=ID '{'
        ('prefix' prefix=STRING)?
        'collection' collection=ID
        ('file' file=Path 'default' fileDefault=STRING)?
        'retired' 'when' retired=Path 'is' retiredValue=STRING
        links+=Link*
    '}';

// `to rule@version` marks references written as `name@3`: only the name before `@` points to the rule.
Link:
    'link' rel=ID 'to' target=[Kind:ID] (versioned?='@version')? ':' paths+=Path (',' paths+=Path)*;

// A path into an object: `data.basis[].source`. `[]` steps into every element of a list.
Path:
    segments+=Segment ('.' segments+=Segment)*;

Segment:
    name=FieldName (many?='[]')?;

// Field names may be keywords of this language, such as `file`.
FieldName returns string:
    ID | 'kind' | 'prefix' | 'collection' | 'file' | 'default' | 'retired' | 'when' | 'is' | 'link' | 'to';

hidden terminal WS: /\s+/;
terminal ID: /[_a-zA-Z][\w-]*/;
terminal STRING: /"[^"]*"/;

hidden terminal ML_COMMENT: /\/\*[\s\S]*?\*\//;
hidden terminal SL_COMMENT: /\/\/[^\n\r]*/;
