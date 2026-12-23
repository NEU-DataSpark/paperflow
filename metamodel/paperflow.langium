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
        ('json' views+=View (',' views+=View)*)?
        links+=Link*
    '}';

// `to rule@version` marks versioned references. A value is written `name@3`, and only the name before `@` points to the rule,
// unless its path ends `with` the field beside it that holds the version: `envelope.data.rules[].name with version`.
Link:
    'link' rel=ID 'to' target=[Kind:ID] (versioned?='@version')? ':' paths+=Path (',' paths+=Path)*;

// How a part of the object appears in the `--json` output of the CLI (`{ id, kind, file, data }`).
// A kind without views appears as it is read.
View:
    from=Path 'as' to=Path;

// A path into an object: `data.basis[].source`. `[]` steps into every element of a list.
// `with` is only for the paths of a versioned link (see Link).
Path:
    segments+=Segment ('.' segments+=Segment)* ('with' version=FieldName)?;

Segment:
    name=FieldName (many?='[]')?;

// Field names may be keywords of this language, such as `file`.
FieldName returns string:
    ID | 'kind' | 'prefix' | 'collection' | 'file' | 'default' | 'retired' | 'when' | 'is' | 'json' | 'as' | 'link' | 'to' | 'with';

hidden terminal WS: /\s+/;
terminal ID: /[_a-zA-Z][\w-]*/;
terminal STRING: /"[^"]*"/;

hidden terminal ML_COMMENT: /\/\*[\s\S]*?\*\//;
hidden terminal SL_COMMENT: /\/\/[^\n\r]*/;
